import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { DevaimApi, InvokeApi, Project, PublishedComment, ReviewPublication } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import FunctionalReviewReportView from './FunctionalReviewReportView.vue';

const PROJECT = generateProject({ worktreePath: '/worktrees/one' });
const FILE = 'reviews/functional-review.md';
const REPORT = '# Report\n\nIt works.\n';
const AGENT_REPORT = '# By the agent\n';
const TITLE = text('review.panel.reportTitle', { review: text('domain.reviews.functionalReview.label') });
const PUBLICATION: ReviewPublication = { repo: 'acme/shop', issueNumber: 42, branch: 'devaim-reviews', imageCount: 0, comment: null };
const COMMENT: PublishedComment = {
  id: 7,
  url: 'https://github.com/acme/shop/issues/42#issuecomment-7',
  publishedAt: '2026-12-24T10:00:00.000Z',
};
const AGENT_HINT = 'The agent changed this file while you were editing it. Load the agent version or keep yours first.';

afterEach(() => {
  localStorage.clear();
});

// Opens the report, shown, of a project whose file holds markdown.
async function openReport({
  markdown = REPORT,
  project = PROJECT,
  calls = {},
  language = 'en',
}: { markdown?: string | null; project?: Project; calls?: Partial<InvokeApi>; language?: Language } = {}) {
  const file = { content: markdown };
  const devaim = createFakeDevaim({
    readDevaimFile: () => Promise.resolve(file.content),
    writeDevaimFile: (_projectId, _fileName, content) => {
      file.content = content;
      return Promise.resolve();
    },
    fetchFunctionalReviewPublication: () => Promise.resolve(PUBLICATION),
    publishFunctionalReview: () => Promise.resolve(COMMENT),
    openExternal: () => Promise.resolve(),
    ...calls,
  } satisfies Partial<DevaimApi>);
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [project]);
  const mount = () => app.mountScreen(FunctionalReviewReportView, { projectId: project.id, title: TITLE, isShown: true });
  const { host, mounted } = await mount();
  await settle();
  return {
    host,
    devaim,
    file,
    // The user opens another report, then this one again.
    openAgain: async () => {
      mounted.unmount();
      await settle();
      await mount();
      await settle();
    },
    // The user goes to another tab, then comes back.
    showAgain: async () => {
      for (const isShown of [false, true]) {
        mounted.update({ projectId: project.id, title: TITLE, isShown });
        await settle();
      }
    },
    writeAsAgent: async (content: string | null) => {
      file.content = content;
      devaim.emit('devaimFileChanged', { projectId: project.id, fileName: FILE, content });
      await settle();
    },
  };
}

// Lets what was answered reach the screen, and Milkdown draw itself.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  await nextTick();
}

const findButton = (name: string) => screen.getByRole('button', { name });
const findBox = () => screen.getByRole('textbox', { name: 'Functional review report' });
const isEditing = () => screen.queryAllByRole('textbox').length > 0;
const readAlerts = () => screen.queryAllByRole('alert').flatMap(({ textContent }) => (textContent ? [textContent] : []));

async function click(name: string): Promise<void> {
  await userEvent.click(findButton(name));
  await settle();
}

async function answerDialog(name: string): Promise<void> {
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
  await settle();
}

// Opens the editor and types at the start of the text: happy-dom does not write typed text in an editable element.
async function typeDraft(): Promise<void> {
  await click('Edit');
  findBox().focus();
  await userEvent.paste('Draft ');
}

// happy-dom lays nothing out: each block is 100 px high, and the first one is 30 px under the top of a page that scrolls.
function layOutBlocks(texts: string[]): void {
  const style = document.createElement('style');
  style.textContent = '.doc-scroll { overflow-y: auto; }';
  document.head.append(style);
  onTestFinished(() => {
    style.remove();
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const rank = texts.indexOf(this.textContent);
    const scrollTop = this.closest('.doc-scroll')?.scrollTop ?? 0;
    return rank === -1 ? new DOMRect() : new DOMRect(0, 30 + rank * 100 - scrollTop, 0, 100);
  });
}

function describeHtml(html: string) {
  const template = document.createElement('div');
  template.innerHTML = html;
  return describeMarkup(template);
}

describe('the report of the functional review, to read', () => {
  it('draws the bar and the page as the old window did, with a place for the comment and for an error', async () => {
    const { host } = await openReport();

    // The markup of the old window, from devaim 0.8.0. The banners were hidden there while they had nothing to say.
    expect(describeMarkup(host)).toEqual(
      describeHtml(
        '<div class="doc-panel"><div class="panel-toolbar"><span class="panel-toolbar-title">Functional review report</span>' +
          '<div class="toolbar-actions"><button class="button button-small" type="button">Edit</button>' +
          '<button class="button button-primary button-small" type="button">Publish on the issue</button></div></div>' +
          '<div class="banner-region" role="status"></div><div class="banner-region" role="alert"></div><div class="banner-region" role="alert"></div>' +
          '<div class="doc-scroll" tabindex="0" role="region" aria-label="Functional review report"><div class="doc-page">' +
          '<article class="markdown-body"><h1>Report</h1>\n<p>It works.</p>\n</article></div></div></div>',
      ),
    );
  });

  it.each([
    { language: 'en', none: 'No report yet. Run the review first.', buttons: ['Edit', 'Publish on the issue'] },
    { language: 'fr', none: "Pas encore de rapport. Lancez d'abord la revue.", buttons: ['Modifier', 'Publier sur le ticket'] },
  ] as const)(
    'says in $language that there is no report yet, and offers nothing until the agent writes it',
    async ({ language, none, buttons }) => {
      const { writeAsAgent } = await openReport({ markdown: null, language });
      const listAvailable = () =>
        screen.getAllByRole<HTMLButtonElement>('button').flatMap(({ disabled, textContent }) => (disabled ? [] : [textContent]));
      const atFirst = { hasNone: screen.queryByText(none) !== null, available: listAvailable() };

      await writeAsAgent(REPORT);

      expect({ atFirst, title: screen.getByRole('heading').textContent, available: listAvailable() }).toEqual({
        atFirst: { hasNone: true, available: [] },
        title: 'Report',
        available: buttons,
      });
    },
  );

  it('shows the images next to the report only, and opens its links in the browser', async () => {
    const { devaim } = await openReport({
      markdown: '![One](functional-review/a.png)\n\n![Two](../b.png)\n\n![Three](c.svg)\n\n[The run](https://example.com/run)\n',
    });

    await userEvent.click(screen.getByRole('link', { name: 'The run' }));

    const addresses = ['One', 'Two', 'Three'].map(
      (name) =>
        screen
          .getByAltText(name)
          .getAttribute('src')
          ?.replace(/\?version=\d+$/, '') ?? null,
    );
    expect({ addresses, opened: devaim.openExternal.mock.calls }).toEqual({
      addresses: ['file:///worktrees/one/.devaim/reviews/functional-review/a.png', null, null],
      opened: [['https://example.com/run']],
    });
  });

  it('offers nothing until the report is read', async () => {
    const reads = answerWhenTold<[string, string], string | null>();

    await openReport({ calls: { readDevaimFile: reads.call } });

    expect(screen.getAllByRole<HTMLButtonElement>('button').map(({ disabled }) => disabled)).toEqual([true, true]);
  });

  it('loads the images again as the tab shows, as a file can hold another image', async () => {
    const { showAgain } = await openReport({ markdown: '![One](functional-review/a.png)\n' });
    const address = screen.getByAltText('One').getAttribute('src');

    await showAgain();

    expect(screen.getByAltText('One').getAttribute('src')).not.toBe(address);
  });

  it('says why the report cannot be read, again at each read, and reads it each time the tab shows', async () => {
    const readDevaimFile = vi
      .fn<InvokeApi['readDevaimFile']>()
      .mockResolvedValueOnce(REPORT)
      .mockRejectedValueOnce(new Error('EACCES'))
      .mockRejectedValueOnce(new Error('EACCES'))
      .mockResolvedValue(AGENT_REPORT);
    const { host, showAgain } = await openReport({ calls: { readDevaimFile } });
    await showAgain();
    const first = screen.getByText('EACCES');
    const onceFailed = { title: screen.getByRole('heading').textContent, issues: await listAxeViolations(host) };

    await showAgain();
    const isDrawnAnew = screen.getByText('EACCES') !== first;
    await showAgain();

    expect({ onceFailed, isDrawnAnew, alerts: readAlerts(), title: screen.getByRole('heading').textContent }).toEqual({
      onceFailed: { title: 'Report', issues: [] },
      isDrawnAnew: true,
      alerts: [],
      title: 'By the agent',
    });
  });

  it.each([
    { source: 'trello', key: 'Rem1', number: null },
    { source: 'none', key: '', number: null },
  ] as const)('offers no Publish for a project whose issue is on $source', async (issue) => {
    await openReport({ project: generateProject({ issue: { ...PROJECT.issue, ...issue } }) });

    expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['Edit']);
  });
});

describe('the report of the functional review, to edit', () => {
  it('goes to the editor and back with the same button, which keeps the focus, and has no accessibility issue', async () => {
    const { host } = await openReport();
    const button = findButton('Edit');

    await click('Edit');
    const inEditor = {
      text: findBox().textContent,
      title: screen.getByText(`.devaim/${FILE}`).className,
      isFocused: document.activeElement === button,
      issues: await listAxeViolations(host),
    };
    await click('Preview');

    expect({ inEditor, isEditing: isEditing(), isFocused: document.activeElement === findButton('Edit') }).toEqual({
      inEditor: { text: 'ReportIt works.', title: 'panel-toolbar-title', isFocused: true, issues: [] },
      isEditing: false,
      isFocused: true,
    });
  });

  it('says what to write in an empty report', async () => {
    await openReport({ markdown: '' });

    await click('Edit');

    expect(findBox().querySelector('[data-placeholder]')?.getAttribute('data-placeholder')).toBe('Write the report, or type / for blocks');
  });

  it('saves what the user typed before it shows the page', async () => {
    const { file } = await openReport();
    await typeDraft();

    await click('Preview');

    expect({ file: file.content, title: screen.getByRole('heading').textContent }).toEqual({
      file: '# DraftReport\n\nIt works.\n',
      title: 'DraftReport',
    });
  });

  it.each(['Preview', 'Publish on the issue'])(
    'stays in the editor on %s while the user must choose a version, and says so',
    async (button) => {
      const { devaim, file, writeAsAgent } = await openReport();
      await typeDraft();
      await writeAsAgent(AGENT_REPORT);
      devaim.fetchFunctionalReviewPublication.mockClear();

      await click(button);
      const first = screen.getByText(AGENT_HINT);
      await click(button);
      const isDrawnAnew = screen.getByText(AGENT_HINT) !== first;
      const onceRefused = {
        alerts: readAlerts(),
        isEditing: isEditing(),
        isAsked: screen.queryByRole('dialog') !== null,
        file: file.content,
        reads: devaim.fetchFunctionalReviewPublication.mock.calls.length,
      };
      await click('Keep my version');

      expect({ isDrawnAnew, onceRefused, alerts: readAlerts(), file: file.content }).toEqual({
        isDrawnAnew: true,
        onceRefused: { alerts: [AGENT_HINT], isEditing: true, isAsked: false, file: AGENT_REPORT, reads: 0 },
        alerts: [],
        file: '# DraftReport\n\nIt works.\n',
      });
    },
  );

  it.each(['Preview', 'Publish on the issue'])('stays in the editor on %s when the save fails, and says why', async (button) => {
    await openReport({ calls: { writeDevaimFile: () => Promise.reject(new Error('ENOSPC')) } });
    await typeDraft();

    await click(button);

    expect({ alerts: readAlerts(), text: findBox().textContent, isAsked: screen.queryByRole('dialog') !== null }).toEqual({
      alerts: ['Not saved: ENOSPC'],
      text: 'DraftReportIt works.',
      isAsked: false,
    });
  });

  it('opens again in the editor, with the question, while the text of the user waits for a choice', async () => {
    const { openAgain, writeAsAgent } = await openReport();
    await typeDraft();
    await writeAsAgent(AGENT_REPORT);

    await openAgain();

    expect({ text: findBox().textContent, isAsked: screen.queryByRole('button', { name: 'Keep my version' }) !== null }).toEqual({
      text: 'DraftReportIt works.',
      isAsked: true,
    });
  });

  it('stays in the editor on Preview while a kept text cannot be saved, as the report cannot be read', async () => {
    const readDevaimFile = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValue(REPORT);
    const { openAgain, writeAsAgent } = await openReport({ calls: { readDevaimFile } });
    await typeDraft();
    readDevaimFile.mockRejectedValue(new Error('EACCES'));
    await writeAsAgent(AGENT_REPORT);
    await openAgain();

    await click('Preview');

    expect({ alerts: readAlerts(), button: screen.queryByRole('button', { name: 'Preview' }) !== null }).toEqual({
      alerts: ['Not saved: EACCES'],
      button: true,
    });
  });

  it('goes back to an empty page when the agent deletes the report meanwhile', async () => {
    const { writeAsAgent } = await openReport();
    await click('Edit');
    await writeAsAgent(null);

    await click('Preview');

    expect({ isEditing: isEditing(), hasNone: screen.queryByText('No report yet. Run the review first.') !== null }).toEqual({
      isEditing: false,
      hasNone: true,
    });
  });

  it('opens again on the page once the text is saved', async () => {
    const { openAgain } = await openReport();
    await typeDraft();

    await openAgain();

    expect({ isEditing: isEditing(), title: screen.getByRole('heading').textContent }).toEqual({ isEditing: false, title: 'DraftReport' });
  });

  it('says once, in the editor, that the report cannot be read', async () => {
    const readDevaimFile = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValueOnce(REPORT).mockRejectedValue(new Error('EACCES'));
    const { showAgain } = await openReport({ calls: { readDevaimFile } });
    await click('Edit');

    await showAgain();

    expect({ alerts: readAlerts(), places: screen.getAllByText(/EACCES/).map(({ textContent }) => textContent) }).toEqual({
      alerts: [],
      places: ['Could not open the file: EACCES'],
    });
  });

  it('stores a pasted image next to the report, and shows none from elsewhere', async () => {
    const { devaim } = await openReport({
      markdown: '![Elsewhere](/tmp/b.png)\n',
      calls: { createFunctionalReviewImage: (_projectId, { name }) => Promise.resolve(`functional-review/${name}`) },
    });
    await click('Edit');
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File(['bytes'], 'shot.png', { type: 'image/png' }));

    findBox().dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    await settle();

    expect({
      stored: devaim.createFunctionalReviewImage.mock.calls.map(([projectId, { name }]) => [projectId, name]),
      addresses: [...findBox().querySelectorAll('img')].map((image) => image.getAttribute('src')),
    }).toEqual({ stored: [[PROJECT.id, 'shot.png']], addresses: ['file:///worktrees/one/.devaim/reviews/functional-review/shot.png'] });
  });

  it('keeps the place of the user from the page to the editor and back, with the cursor', async () => {
    layOutBlocks(['One', 'Two', 'Three', 'Four']);
    const { host } = await openReport({ markdown: '# One\n\nTwo\n\nThree\n\nFour\n' });
    const findPage = () => host.querySelector('.doc-scroll') ?? host;
    findPage().scrollTop = 250;

    await click('Edit');
    const inEditor = findPage().scrollTop;
    findBox().focus();
    await userEvent.paste('New ');
    const text = findBox().textContent;
    findPage().scrollTop = 120;
    await click('Preview');

    expect({ inEditor, text, onPage: findPage().scrollTop }).toEqual({ inEditor: 250, text: 'OneTwoNewThreeFour', onPage: 120 });
  });

  it.each(['Edit', 'Preview'])('stays at the start on %s when the page is not scrolled', async (button) => {
    layOutBlocks(['One', 'Two']);
    const { host } = await openReport({ markdown: '# One\n\nTwo\n' });
    if (button === 'Preview') await click('Edit');

    await click(button);

    expect(host.querySelector('.doc-scroll')?.scrollTop).toBe(0);
  });
});

describe('the report of the functional review, to publish', () => {
  it.each([
    {
      state: 'a first time, with no image',
      publication: PUBLICATION,
      language: 'en',
      button: 'Publish on the issue',
      dialog: 'Publish the report on acme/shop#42?',
      lines: ['devaim posts the report as a comment on acme/shop#42.', 'Everyone who can see the issue can read the comment.'],
      buttons: ['Cancel', 'Publish on the issue'],
    },
    {
      state: 'again, with one image',
      publication: { ...PUBLICATION, imageCount: 1, comment: COMMENT },
      language: 'en',
      button: 'Update the comment',
      dialog: 'Update the comment on acme/shop#42?',
      lines: [
        'devaim replaces the text of your comment on acme/shop#42 with the report.',
        'The screenshot of the report goes to the branch devaim-reviews of acme/shop, so that GitHub shows it.',
        'Everyone who can see the issue can read the comment.',
        'The screenshots stay on that branch, readable by anyone who can read the repository, even if the comment is edited or deleted.',
      ],
      buttons: ['Cancel', 'Update the comment'],
    },
    {
      state: 'with several images, in French',
      publication: { ...PUBLICATION, imageCount: 3 },
      language: 'fr',
      button: 'Publier sur le ticket',
      dialog: 'Publier le rapport sur acme/shop#42\u00a0?',
      lines: [
        'devaim publie le rapport en commentaire sur acme/shop#42.',
        "Les 3 captures d'écran du rapport vont sur la branche devaim-reviews de acme/shop, pour que GitHub les affiche.",
        'Toutes les personnes qui voient le ticket peuvent lire le commentaire.',
        "Les captures d'écran restent sur cette branche, lisibles par toute personne qui peut lire le dépôt, même si le commentaire est modifié ou supprimé.",
      ],
      buttons: ['Annuler', 'Publier sur le ticket'],
    },
  ] as const)('asks before it publishes $state', async ({ publication, language, button, dialog, lines, buttons }) => {
    const { devaim } = await openReport({ language, calls: { fetchFunctionalReviewPublication: () => Promise.resolve(publication) } });

    await click(button);

    const shown = screen.getByRole('dialog', { name: dialog });
    expect({
      lines: [...shown.querySelectorAll('p')].map(({ textContent }) => textContent),
      buttons: within(shown)
        .getAllByRole('button')
        .map(({ textContent }) => textContent),
      issues: await listAxeViolations(shown),
      publishings: devaim.publishFunctionalReview.mock.calls,
    }).toEqual({ lines, buttons, issues: [], publishings: [] });
  });

  it.each([
    {
      way: 'Cancel',
      leave: () => {
        within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }).click();
      },
    },
    // The browser closes the dialog itself.
    {
      way: 'Escape',
      leave: () => {
        screen.getByRole<HTMLDialogElement>('dialog').close();
      },
    },
  ])('publishes nothing on $way, and gives the focus back to the button', async ({ leave }) => {
    const { devaim } = await openReport();
    await click('Publish on the issue');

    leave();
    await settle();
    const isFocused = document.activeElement === findButton('Publish on the issue');
    const isAsked = screen.queryByRole('dialog') !== null;
    await click('Publish on the issue');

    expect({
      isAsked,
      isFocused,
      isAskedAgain: screen.queryByRole('dialog') !== null,
      publishings: devaim.publishFunctionalReview.mock.calls,
    }).toEqual({ isAsked: false, isFocused: true, isAskedAgain: true, publishings: [] });
  });

  it('is busy while it publishes, then links to the comment, and says how long ago it was posted', async () => {
    vi.setSystemTime('2026-12-24T12:00:30.000Z');
    const publishings = answerWhenTold<[string], PublishedComment>();
    const { devaim, host } = await openReport({ calls: { publishFunctionalReview: publishings.call } });
    await click('Publish on the issue');
    await answerDialog('Publish on the issue');
    const describeButton = (name: string) => {
      const button = findButton(name);
      return {
        isBusy: button.getAttribute('aria-busy'),
        isOff: button.getAttribute('aria-disabled'),
        isFocused: button === document.activeElement,
      };
    };
    const meanwhile = { publish: describeButton('Publishing…'), edit: describeButton('Edit') };
    await userEvent.click(findButton('Publishing…'));
    await userEvent.click(findButton('Edit'));
    const isIgnored = !isEditing() && screen.queryByRole('dialog') === null;

    publishings.answers[0]?.resolve(COMMENT);
    await settle();

    const link = screen.getByRole('link', { name: 'Open the comment on GitHub' });
    expect({
      calls: devaim.publishFunctionalReview.mock.calls,
      meanwhile,
      isIgnored,
      publish: describeButton('Update the comment'),
      banner: describeMarkup(link.closest('.banner-region') ?? host),
    }).toEqual({
      calls: [[PROJECT.id]],
      meanwhile: { publish: { isBusy: 'true', isOff: 'true', isFocused: true }, edit: { isBusy: null, isOff: 'true', isFocused: false } },
      isIgnored: true,
      publish: { isBusy: null, isOff: null, isFocused: false },
      banner: {
        tag: 'div',
        attributes: { class: 'banner-region', role: 'status' },
        children: [
          {
            tag: 'div',
            attributes: { class: 'banner' },
            children: [
              { tag: 'span', attributes: {}, children: ['Last published 2 hours ago.'] },
              { tag: 'a', attributes: { class: 'link-button', href: COMMENT.url }, children: ['Open the comment on GitHub'] },
            ],
          },
        ],
      },
    });
  });

  it.each([
    { language: 'en', expected: ['Last published just now.', 'Last published 3 hours ago.'] },
    { language: 'fr', expected: ["Dernière publication à l'instant.", 'Dernière publication il y a 3 heures.'] },
  ] as const)('counts how long ago the comment was posted each time the tab shows, in $language', async ({ language, expected }) => {
    vi.setSystemTime('2026-12-24T10:00:10.000Z');
    const { showAgain } = await openReport({
      language,
      calls: { fetchFunctionalReviewPublication: () => Promise.resolve({ ...PUBLICATION, comment: COMMENT }) },
    });
    const readTime = () => screen.getByRole('link').previousElementSibling?.textContent;
    const atFirst = readTime();

    vi.setSystemTime('2026-12-24T13:00:10.000Z');
    await showAgain();

    expect([atFirst, readTime()]).toEqual(expected);
  });

  it('counts how long ago the comment was posted from the publishing, not from when the report opened', async () => {
    vi.setSystemTime('2026-12-24T09:00:00.000Z');
    await openReport();
    vi.setSystemTime('2026-12-24T10:05:00.000Z');

    await click('Publish on the issue');
    await answerDialog('Publish on the issue');

    expect(screen.getByRole('link').previousElementSibling?.textContent).toBe('Last published 5 minutes ago.');
  });

  it('asks from the page when the user publishes from the editor, with the text saved', async () => {
    const { file } = await openReport();
    await typeDraft();

    await click('Publish on the issue');

    expect({ isEditing: isEditing(), isAsked: screen.queryByRole('dialog') !== null, file: file.content }).toEqual({
      isEditing: false,
      isAsked: true,
      file: '# DraftReport\n\nIt works.\n',
    });
  });

  it('follows in the dialog what the agent writes meanwhile', async () => {
    let imageCount = 0;
    const { writeAsAgent } = await openReport({
      calls: { fetchFunctionalReviewPublication: () => Promise.resolve({ ...PUBLICATION, imageCount }) },
    });
    await click('Publish on the issue');
    const countLines = () => screen.getByRole('dialog').querySelectorAll('p').length;
    const atFirst = countLines();

    imageCount = 1;
    await writeAsAgent('![New](functional-review/new.png)\n');

    expect([atFirst, countLines()]).toEqual([2, 4]);
  });

  it('closes the dialog when it can no longer tell what is posted, and says why', async () => {
    const fetchFunctionalReviewPublication = vi.fn<InvokeApi['fetchFunctionalReviewPublication']>().mockResolvedValue(PUBLICATION);
    const { writeAsAgent } = await openReport({ calls: { fetchFunctionalReviewPublication } });
    await click('Publish on the issue');
    fetchFunctionalReviewPublication.mockRejectedValueOnce(new Error('EACCES'));

    await writeAsAgent('![New](functional-review/new.png)\n');
    const onceFailed = { isAsked: screen.queryByRole('dialog') !== null, alerts: readAlerts() };
    await writeAsAgent(AGENT_REPORT);

    expect({ onceFailed, isAsked: screen.queryByRole('dialog') !== null, alerts: readAlerts() }).toEqual({
      onceFailed: { isAsked: false, alerts: ['EACCES'] },
      isAsked: false,
      alerts: [],
    });
  });

  it('asks nothing once the user went back to the editor', async () => {
    const reads = answerWhenTold<[string], ReviewPublication | null>();
    await openReport({ calls: { fetchFunctionalReviewPublication: reads.call } });
    for (const read of reads.answers) read.resolve(PUBLICATION);
    await settle();
    await click('Publish on the issue');
    await click('Edit');

    for (const read of reads.answers) read.resolve(PUBLICATION);
    await settle();

    expect({ isEditing: isEditing(), isAsked: screen.queryByRole('dialog') !== null }).toEqual({ isEditing: true, isAsked: false });
  });

  it('says both why the publishing failed and why the report cannot be read', async () => {
    const readDevaimFile = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValueOnce(REPORT).mockRejectedValue(new Error('EACCES'));
    const { showAgain } = await openReport({
      calls: { readDevaimFile, publishFunctionalReview: () => Promise.reject(new Error('HTTP 502')) },
    });
    await showAgain();
    const whileUnread = readAlerts();

    await click('Publish on the issue');
    await answerDialog('Publish on the issue');

    expect([whileUnread, readAlerts()]).toEqual([['EACCES'], ['HTTP 502', 'EACCES']]);
  });

  it('posts one comment for a double click on Publish, and on its confirmation', async () => {
    const { devaim } = await openReport();
    const button = findButton('Publish on the issue');
    button.click();
    button.click();
    await settle();
    const dialogs = screen.getAllByRole('dialog');

    const confirmation = within(dialogs[0] as HTMLElement).getByRole('button', { name: 'Publish on the issue' });
    confirmation.click();
    confirmation.click();
    await settle();

    expect({ dialogs: dialogs.length, publishings: devaim.publishFunctionalReview.mock.calls.length }).toEqual({
      dialogs: 1,
      publishings: 1,
    });
  });

  it('asks nothing when it cannot read where the report goes, and says why each time', async () => {
    const fetchFunctionalReviewPublication = vi
      .fn<InvokeApi['fetchFunctionalReviewPublication']>()
      .mockResolvedValueOnce(PUBLICATION)
      .mockRejectedValue(new Error('EACCES'));
    await openReport({ calls: { fetchFunctionalReviewPublication } });

    await click('Publish on the issue');
    const first = screen.getByText('EACCES');
    await click('Publish on the issue');

    expect({
      isAsked: screen.queryByRole('dialog') !== null,
      alerts: readAlerts(),
      isDrawnAnew: screen.getByText('EACCES') !== first,
    }).toEqual({ isAsked: false, alerts: ['EACCES'], isDrawnAnew: true });
  });

  it('says why the publishing failed, while the user edits and when the report opens again', async () => {
    const { host, openAgain } = await openReport({ calls: { publishFunctionalReview: () => Promise.reject(new Error('HTTP 502')) } });
    await click('Publish on the issue');
    await answerDialog('Publish on the issue');
    const onceFailed = { alerts: readAlerts(), issues: await listAxeViolations(host) };
    await click('Edit');
    const whileEdited = readAlerts();
    await click('Preview');

    await openAgain();

    expect({ onceFailed, whileEdited, alerts: readAlerts() }).toEqual({
      onceFailed: { alerts: ['HTTP 502'], issues: [] },
      whileEdited: ['HTTP 502'],
      alerts: ['HTTP 502'],
    });
  });
});
