import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { DevaimApi, InvokeApi } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { REFRESH_BUTTON_PLACE, cloneWithRefreshButtonPlace, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { DecisionsView, IssueView, projectsQuery } from '../index.ts';

const PROJECT = generateProject({ worktreePath: '/worktrees/one' });
const VIEWS = { issue: IssueView, decisions: DecisionsView };

// Mounts a tab of the project, shown, on a file that holds markdown.
async function drawTab(
  tab: keyof typeof VIEWS,
  { markdown = null, calls = {} }: { markdown?: string | null; calls?: Partial<InvokeApi> } = {},
) {
  const devaim = createFakeDevaim({
    readDevaimFile: () => Promise.resolve(markdown),
    openExternal: () => Promise.resolve(),
    ...calls,
  } satisfies Partial<DevaimApi>);
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  const { host, mounted } = await app.mountScreen(VIEWS[tab], { projectId: PROJECT.id, isShown: true });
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
      devaim.emit('devaimFileChanged', { projectId: PROJECT.id, fileName: `${tab}.md`, content });
      await settle();
    },
  };
}

// Lets what was answered reach the screen.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}

function describeHtml(html: string) {
  const template = document.createElement('div');
  template.innerHTML = html;
  return describeMarkup(template);
}

describe('the Issue and Decisions tabs', () => {
  it.each([
    {
      tab: 'issue',
      title: 'Issue',
      actions: REFRESH_BUTTON_PLACE,
      none: 'The issue was not saved.',
    },
    {
      tab: 'decisions',
      title: 'Decisions settled with the agent',
      actions: '',
      none: 'No decision yet. The agent grills you on the open points before it plans, and writes each decision here.',
    },
  ] as const)('draw $tab as the old window did, with a place for an error', async ({ tab, title, actions, none }) => {
    const { host, writeAsAgent } = await drawTab(tab);
    const describeTab = () =>
      describeMarkup(cloneWithRefreshButtonPlace(host), (name, value) => (name === 'src' ? value.replace(/\d+$/, 'now') : value));
    const empty = describeTab();

    await writeAsAgent('# Notes\n\n![Screen](shots/a.png)\n');
    const drawn = describeTab();

    // The markup of the old window, from devaim 0.8.0. The place of the error, the class of the paragraph and the version
    // of the image are new.
    const buildTab = (page: string) =>
      `<div class="doc-panel"><div class="panel-toolbar"><span class="panel-toolbar-title">${title}</span><div class="toolbar-actions">${actions}</div></div>` +
      `<p class="form-error" role="alert" hidden></p><div class="doc-scroll"><div class="doc-page">${page}</div></div></div>`;
    expect({ empty, drawn }).toEqual({
      empty: describeHtml(buildTab(`<p class="doc-empty muted">${none}</p>`)),
      drawn: describeHtml(
        buildTab(
          '<article class="markdown-body"><h1>Notes</h1>\n<p><img alt="Screen" src="file:///worktrees/one/.devaim/shots/a.png?version=now"></p>\n</article>',
        ),
      ),
    });
  });

  it.each([
    { tab: 'issue', address: null, reason: 'as the issue comes from the web' },
    { tab: 'decisions', address: '/tmp/b.png', reason: 'as the agent can make it there' },
  ] as const)('give $address for an image elsewhere on the computer in $tab, $reason', async ({ tab, address }) => {
    await drawTab(tab, { markdown: '![Screen](/tmp/b.png)' });

    expect(
      screen
        .getByRole('img', { name: 'Screen' })
        .getAttribute('src')
        ?.replace(/^file:\/\/|\?version=\d+$/g, '') ?? null,
    ).toBe(address);
  });

  it('show nothing on the page until the file is read', async () => {
    const reads = answerWhenTold<[string, string], string | null>();

    await drawTab('decisions', { calls: { readDevaimFile: reads.call } });

    expect({ hasNone: screen.queryByText(/^No decision yet/) !== null, hasArticle: screen.queryByRole('article') !== null }).toEqual({
      hasNone: false,
      hasArticle: false,
    });
  });

  it('open a link in the browser', async () => {
    const { devaim } = await drawTab('issue', { markdown: '[The issue](https://example.com/1)' });

    await userEvent.click(screen.getByRole('link', { name: 'The issue' }));

    expect(devaim.openExternal.mock.calls).toEqual([['https://example.com/1']]);
  });

  it('refresh the issue once at a time, read it again, and say why a refresh failed above the page', async () => {
    const refreshes = answerWhenTold<[string], undefined>();
    const readDevaimFile = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValueOnce('# Before').mockResolvedValue('# After');
    await drawTab('issue', { calls: { refreshIssue: refreshes.call, readDevaimFile } });
    const button = screen.getByRole('button', { name: 'Refresh from source' });

    await userEvent.click(button);
    await userEvent.click(button);
    const whileRefreshed = {
      refreshes: refreshes.answers.length,
      isBusy: button.getAttribute('aria-disabled'),
      isTurning: button.classList.contains('is-turning'),
    };
    refreshes.answers[0]?.reject(new Error('HTTP 404'));
    await settle();
    const onceFailed = { reason: screen.getByRole('alert').textContent, title: screen.getByRole('heading').textContent };
    await userEvent.click(button);
    refreshes.answers[1]?.resolve(undefined);
    await settle();

    expect({
      whileRefreshed,
      onceFailed,
      reason: screen.queryByRole('alert')?.textContent,
      title: screen.getByRole('heading').textContent,
    }).toEqual({
      whileRefreshed: { refreshes: 1, isBusy: 'true', isTurning: true },
      onceFailed: { reason: 'HTTP 404', title: 'Before' },
      reason: undefined,
      title: 'After',
    });
  });

  it.each(['issue', 'decisions'] as const)('read the file again as the tab shows: %s', async (tab) => {
    const readDevaimFile = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValueOnce('# Before').mockResolvedValue('# After');
    const { showAgain } = await drawTab(tab, { calls: { readDevaimFile } });

    await showAgain();

    expect({ title: screen.getByRole('heading').textContent, reads: readDevaimFile.mock.calls.length }).toEqual({
      title: 'After',
      reads: 2,
    });
  });

  it('say again why the file cannot be read, in the same words, each time a read fails', async () => {
    const readDevaimFile = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValueOnce('# Notes').mockRejectedValue(new Error('EACCES'));
    const { showAgain } = await drawTab('decisions', { calls: { readDevaimFile } });
    await showAgain();
    const alert = screen.getByRole('alert');

    await showAgain();

    expect({ isDrawnAnew: screen.getByRole('alert') !== alert, reason: screen.getByRole('alert').textContent }).toEqual({
      isDrawnAnew: true,
      reason: 'EACCES',
    });
  });

  it('say why the file cannot be read, and have no accessibility issue', async () => {
    const { host } = await drawTab('issue', { calls: { readDevaimFile: () => Promise.reject(new Error('EACCES')) } });

    expect({ reason: screen.getByRole('alert').textContent, issues: await listAxeViolations(host) }).toEqual({
      reason: 'EACCES',
      issues: [],
    });
  });
});
