import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { DevaimApi, InvokeApi } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { InvestigationView, projectsQuery } from '../index.ts';

const PROJECT = generateProject({ worktreePath: '/worktrees/one' });

afterEach(() => {
  localStorage.clear();
});

// Mounts the tab, shown, on a file that holds markdown.
async function drawInvestigation({
  markdown = null,
  calls = {},
  language = 'en',
}: { markdown?: string | null; calls?: Partial<InvokeApi>; language?: Language } = {}) {
  const devaim = createFakeDevaim({
    readDevaimFile: () => Promise.resolve(markdown),
    writeDevaimFile: () => Promise.resolve(),
    ...calls,
  } satisfies Partial<DevaimApi>);
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  const { host, mounted } = await app.mountScreen(InvestigationView, { projectId: PROJECT.id, isShown: true });
  await settle();
  return {
    host,
    devaim,
    // The user goes to another tab, then comes back.
    showAgain: async () => {
      for (const isShown of [false, true]) {
        mounted.update({ projectId: PROJECT.id, isShown });
        await settle();
      }
    },
    writeAsAgent: async (content: string) => {
      devaim.emit('devaimFileChanged', { projectId: PROJECT.id, fileName: 'investigation.md', content });
      await settle();
    },
  };
}

// Lets what was answered reach the screen, and Milkdown draw itself.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  await nextTick();
}

function describeHtml(html: string) {
  const template = document.createElement('div');
  template.innerHTML = html;
  return describeMarkup(template);
}

const findBox = () => screen.getByRole('textbox', { name: 'Investigation' });

// Types at the start of the text: happy-dom does not write typed text in an editable element.
async function typeDraft(): Promise<void> {
  findBox().focus();
  await userEvent.paste('Draft ');
}

async function pasteFiles(...files: File[]): Promise<void> {
  const clipboardData = new DataTransfer();
  for (const file of files) clipboardData.items.add(file);
  findBox().dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  await settle();
}

const generateImage = (name: string) => new File(['bytes'], name, { type: 'image/png' });

describe('the Investigation tab', () => {
  it('draws the bar and the page as the old window did, with a place for the question and for an error', async () => {
    const { host } = await drawInvestigation({ markdown: '# Notes' });

    const page = within(host).getByText('Saved').closest('.doc-panel')?.querySelector('.doc-page');
    page?.firstElementChild?.replaceChildren();

    // The markup of the old window, from devaim 0.8.0. The status was a span there. The editor is the same one.
    expect(describeMarkup(host)).toEqual(
      describeHtml(
        '<div class="doc-panel"><div class="panel-toolbar"><span class="panel-toolbar-title">.devaim/investigation.md</span>' +
          '<div class="toolbar-actions"><p class="muted" role="status">Saved</p></div></div><div class="banner-region" role="status"></div>' +
          '<p class="form-error" role="alert" hidden></p>' +
          '<div class="doc-scroll"><div class="doc-page doc-page-editable"><div class="doc-editor-root"></div></div></div></div>',
      ),
    );
  });

  it.each([
    { language: 'en', status: 'Loading…', opened: 'Saved', placeholder: 'Write the investigation, or type / for blocks' },
    {
      language: 'fr',
      status: 'Chargement…',
      opened: 'Enregistré',
      placeholder: "Rédigez l'investigation, ou tapez / pour insérer un bloc",
    },
  ] as const)(
    'tells how the file goes in $language, and what to write in an empty one',
    async ({ language, status, opened, placeholder }) => {
      const reads = answerWhenTold<[string, string], string | null>();
      const { host } = await drawInvestigation({ language, calls: { readDevaimFile: reads.call } });
      const readStatus = () => within(host).getAllByRole('status')[0]?.textContent;
      const whileRead = { status: readStatus(), boxes: screen.queryAllByRole('textbox').length };

      reads.answers[0]?.resolve('');
      await vi.waitFor(() => {
        expect(readStatus()).toBe(opened);
      });

      expect({ whileRead, placeholder: findBox().querySelector('[data-placeholder]')?.getAttribute('data-placeholder') }).toEqual({
        whileRead: { status, boxes: 0 },
        placeholder,
      });
    },
  );

  it('asks which version to keep in a region that is read out, and has no accessibility issue', async () => {
    const { host, writeAsAgent } = await drawInvestigation({ markdown: '# Notes' });
    await typeDraft();
    await writeAsAgent('# Agent');

    const question = screen.getByText('The agent changed this file while you were editing it.').closest('[role="status"]');
    expect({
      choices: within(question as HTMLElement)
        .getAllByRole('button')
        .map((button) => `${button.className}: ${button.textContent}`),
      issues: await listAxeViolations(host),
    }).toEqual({
      choices: ['button button-small: Load the agent version', 'button button-quiet button-small: Keep my version'],
      issues: [],
    });
  });

  it.each([
    { choice: 'Load the agent version', text: 'Agent', writes: [] },
    { choice: 'Keep my version', text: 'DraftNotes', writes: ['# DraftNotes\n'] },
  ])('gives the focus to the text after $choice', async ({ choice, text, writes }) => {
    // The file holds the version of the agent, as the save reads it first.
    const readDevaimFile = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValueOnce('# Notes').mockResolvedValue('# Agent');
    const { devaim, writeAsAgent } = await drawInvestigation({ calls: { readDevaimFile } });
    await typeDraft();
    await writeAsAgent('# Agent');

    await userEvent.click(screen.getByRole('button', { name: choice }));
    await settle();

    expect({
      isFocused: document.activeElement === findBox(),
      text: findBox().textContent,
      isAsked: screen.queryByRole('button', { name: choice }) !== null,
      writes: devaim.writeDevaimFile.mock.calls.map(([, , content]) => content),
    }).toEqual({ isFocused: true, text, isAsked: false, writes });
  });

  it('reads the file again as the tab shows', async () => {
    const readDevaimFile = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValueOnce('# Before').mockResolvedValue('# After');
    const { showAgain } = await drawInvestigation({ calls: { readDevaimFile } });

    await showAgain();

    expect({ text: findBox().textContent, reads: readDevaimFile.mock.calls.length }).toEqual({ text: 'After', reads: 2 });
  });

  it('adds a pasted image by the link that devaim gives it', async () => {
    const { devaim } = await drawInvestigation({
      markdown: '# Notes',
      calls: { createInvestigationImage: (_projectId, { name }) => Promise.resolve(`investigation/${name}`) },
    });

    await pasteFiles(generateImage('shot.png'));

    expect({
      stored: devaim.createInvestigationImage.mock.calls.map(([projectId, { name }]) => [projectId, name]),
      address: findBox().querySelector('img')?.getAttribute('src'),
    }).toEqual({ stored: [[PROJECT.id, 'shot.png']], address: 'file:///worktrees/one/.devaim/investigation/shot.png' });
  });

  it('adds the images pasted with one that is refused, in their order, and no file that is not an image', async () => {
    const { devaim } = await drawInvestigation({
      calls: {
        createInvestigationImage: (_projectId, { name }) =>
          name === 'notes.png' ? Promise.reject(new Error('Not an image')) : Promise.resolve(`investigation/${name}`),
      },
    });

    await pasteFiles(
      ...['one.png', 'notes.png', 'two.png'].map(generateImage),
      new File(['bytes'], 'notes.pdf', { type: 'application/pdf' }),
    );

    expect({
      asked: devaim.createInvestigationImage.mock.calls.map(([, { name }]) => name),
      addresses: [...findBox().querySelectorAll('img')].map((image) => image.getAttribute('src')?.split('/').at(-1)),
      reason: screen.getByRole('alert').textContent,
    }).toEqual({ asked: ['one.png', 'notes.png', 'two.png'], addresses: ['one.png', 'two.png'], reason: 'Not an image' });
  });

  it('says why a pasted image was not added, again at each one, until the user goes on, and leaves no mark in the text', async () => {
    await drawInvestigation({ markdown: '# Notes', calls: { createInvestigationImage: () => Promise.reject(new Error('Not an image')) } });
    await pasteFiles(generateImage('notes.png'));
    const alert = screen.getByRole('alert');
    const onceRefused = { reason: alert.textContent, text: findBox().textContent };

    await pasteFiles(generateImage('notes.png'));
    const isDrawnAnew = screen.getByRole('alert') !== alert;
    await typeDraft();
    await vi.waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });

    expect({ onceRefused, isDrawnAnew }).toEqual({ onceRefused: { reason: 'Not an image', text: 'Notes' }, isDrawnAnew: true });
  });

  it('keeps the focus on the choice when the version of the agent cannot be read', async () => {
    const readDevaimFile = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValueOnce('# Notes').mockRejectedValue(new Error('EACCES'));
    const { writeAsAgent } = await drawInvestigation({ calls: { readDevaimFile } });
    await typeDraft();
    await writeAsAgent('# Agent');
    const choice = screen.getByRole('button', { name: 'Load the agent version' });

    await userEvent.click(choice);
    await settle();

    expect(document.activeElement).toBe(choice);
  });

  it('shows the images of the .devaim folder, and those the agent made elsewhere on the computer', async () => {
    await drawInvestigation({ markdown: '![One](shots/a.png)\n\n![Two](/tmp/b.png)\n' });

    const addresses = [...findBox().querySelectorAll('img')].map((image) => image.getAttribute('src'));
    expect(addresses).toEqual(['file:///worktrees/one/.devaim/shots/a.png', '/tmp/b.png']);
  });
});
