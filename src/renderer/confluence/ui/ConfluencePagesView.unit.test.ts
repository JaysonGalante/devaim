import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { ConfluenceTree, InvokeApi, PageLocalState, PageNode, Project, ProjectChanges } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { mapPageTree } from '#shared/page-tree.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generatePageNode } from '#test-support/generators/page-node.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { REFRESH_BUTTON_PLACE, cloneWithRefreshButtonPlace, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { ConfluencePagesView, confluenceTreeQuery } from '../index.ts';

const PROJECT = generateProject({ type: 'dri', confluencePageId: '100', worktreePath: '/worktrees/one' });
const ROOT = generatePageNode({
  id: '100',
  title: 'Spec',
  children: [
    generatePageNode({ id: '101', title: 'Rights', children: [generatePageNode({ id: '103', title: 'Deputies' })] }),
    generatePageNode({ id: '102', title: 'Limit' }),
  ],
});
const COPIES = {
  '100': '# Spec\n\nThe goal.\n',
  '101': '# Rights\n\nTeam leads only.\n',
  '102': '# Limit\n\nTo define.\n',
  '103': '# Deputies\n\nAsk Legal.\n',
};
const AGENT_LIMIT = '# Limit\n\nFive a week.\n';
const AGENT_HINT = 'The agent changed this file while you were editing it. Load the agent version or keep yours first.';
const PAGE_GONE = 'This page is no longer under the linked Confluence page. Choose another one.';
const MINUTE_MS = 60 * 1000;

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

// Opens the card, shown, of a project linked to the pages. The fake main process holds the file of each copy, and what it
// was at the last sync.
async function openPages({
  project = PROJECT,
  root = ROOT,
  copyAge = 0,
  copies = {},
  calls = {},
  language = 'en',
}: {
  project?: Project;
  // Null for a project whose pages were never copied.
  root?: PageNode | null;
  copyAge?: number;
  copies?: Partial<Record<keyof typeof COPIES, string | null>>;
  calls?: Partial<InvokeApi>;
  language?: Language;
} = {}) {
  const synced: Record<string, string | null | undefined> = { ...COPIES };
  const files: Record<string, string | null | undefined> = { ...COPIES, ...copies };
  const copy = { root, syncedAt: new Date(Date.now() - copyAge).toISOString() };
  const findLocalState = (page: PageNode): PageLocalState => {
    if (page.hasLeft) return 'left';
    if (files[page.id] === synced[page.id]) return 'synced';
    return page.version === page.baseVersion ? 'changed' : 'conflict';
  };
  const readTree = (): ConfluenceTree | null =>
    copy.root && { syncedAt: copy.syncedAt, root: mapPageTree(copy.root, (page) => ({ localState: findLocalState(page) })) };
  const findId = (fileName: string) => /(\d+)\.md$/.exec(fileName)?.[1] ?? '';
  const devaim = createFakeDevaim({
    readConfluenceTree: () => Promise.resolve(readTree()),
    syncConfluence: () => {
      Object.assign(copy, { root: copy.root ?? ROOT, syncedAt: new Date().toISOString() });
      return Promise.resolve(readTree());
    },
    pushConfluencePage: (_projectId, pageId) => {
      synced[pageId] = files[pageId];
      return Promise.resolve(readTree());
    },
    discardConfluenceChanges: (_projectId, pageId) => {
      files[pageId] = synced[pageId];
      return Promise.resolve(readTree());
    },
    readDevaimFile: (_projectId, fileName) => Promise.resolve(files[findId(fileName)] ?? null),
    writeDevaimFile: (_projectId, fileName, content) => {
      files[findId(fileName)] = content;
      return Promise.resolve();
    },
    updateProject: () => Promise.resolve({ ...project, confluencePageId: '100' }),
    openExternal: () => Promise.resolve(),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [project]);
  const { host, mounted } = await app.mountScreen(ConfluencePagesView, { projectId: project.id, isShown: true });
  const show = async (isShown: boolean) => {
    mounted.update({ projectId: project.id, isShown });
    await settle();
  };
  await settle();
  return {
    host,
    devaim,
    files,
    copy,
    show,
    queryClient: app.data.queryClient,
    close: async () => {
      mounted.unmount();
      await settle();
    },
    writeAsAgent: async (pageId: string, content: string | null) => {
      files[pageId] = content;
      devaim.emit('devaimFileChanged', { projectId: project.id, fileName: `confluence/pages/${pageId}.md`, content });
      await settle();
    },
  };
}

// Lets what was answered reach the screen, and Milkdown draw itself.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  await nextTick();
}

const findList = () => screen.getByRole('navigation', { name: 'Confluence pages' });
const listPages = () => within(findList()).getAllByRole('button');
// The titles of the list, with the state of each page, and brackets around the one on screen.
const describePages = () =>
  listPages().map((page) => (page.getAttribute('aria-current') === 'page' ? `[${page.textContent}]` : page.textContent));
const findPage = (title: string) => within(findList()).getByRole('button', { name: new RegExp(`^${title}`) });
const findButton = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const findReader = (title: string) => screen.getByRole('region', { name: title });
const readAlerts = () => screen.queryAllByRole('alert').flatMap(({ textContent }) => (textContent ? [textContent] : []));
// The warnings that a screen reader says as they show.
const readWarnings = () =>
  screen.getAllByRole('status').flatMap((status) => [...status.querySelectorAll('.banner-inline')].map(({ textContent }) => textContent));
// How the copy goes. A screen reader says the news by itself, and not the age of the copy.
const readNews = () => screen.getAllByRole('status')[0]?.textContent;
const readState = () => readNews() || screen.getByText(/^Synced /).textContent;
const isEditing = () => screen.queryAllByRole('textbox').length > 0;
// The warning box that says why a page cannot be pushed: its texts, then its button.
const describeWarning = (title: string) => {
  const box = screen.getByText(title).closest<HTMLElement>('.banner-inline');
  return box && [...box.querySelectorAll('p, button')].map(({ textContent }) => textContent);
};
// The actions of the page that the user can take now.
const listActions = () =>
  ['Edit', 'Done editing', 'Push to Confluence', 'Discard local changes', 'Open in Confluence'].filter((name) => {
    const button = screen.queryByRole<HTMLButtonElement>('button', { name });
    return button && !button.disabled && button.getAttribute('aria-disabled') !== 'true';
  });

async function click(button: HTMLElement): Promise<void> {
  await userEvent.click(button);
  await settle();
}

// Opens the editor of a page and types at the start of its text: happy-dom does not write typed text in an editable element.
async function typeDraft(title: string): Promise<void> {
  await click(findPage(title));
  await click(findButton('Edit'));
  screen.getByRole('textbox', { name: title }).focus();
  await userEvent.paste('Draft ');
}

async function pasteImages(title: string, ...names: string[]): Promise<void> {
  const clipboardData = new DataTransfer();
  for (const name of names) clipboardData.items.add(new File([name], name, { type: 'image/png' }));
  screen
    .getByRole('textbox', { name: title })
    .dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  await settle();
}

function describeHtml(html: string) {
  const template = document.createElement('div');
  template.innerHTML = html;
  return describeMarkup(template);
}

describe('the Confluence pages of a project', () => {
  it('are drawn as the old window did, with a title of level 2 and a page that the keyboard can scroll', async () => {
    const { host } = await openPages({ copies: { '101': '# Rights\n\nMine.\n' } });

    // The markup of the old window, from devaim 0.9.0, but for the title, the element of the state, and the scroll box.
    expect(describeMarkup(cloneWithRefreshButtonPlace(host))).toEqual(
      describeHtml(
        '<section class="card"><div class="card-header"><h2 class="card-title" tabindex="-1">Confluence pages</h2>' +
          `<p class="muted" role="status">Synced just now</p>${REFRESH_BUTTON_PLACE}</div>` +
          '<p class="field-hint">You and the agent can edit the copied pages. devaim pushes a page to Confluence only when you click “Push to Confluence” and confirm.</p>' +
          '<p class="form-error" role="alert" hidden=""></p>' +
          '<div class="page-browser"><nav class="page-tree" aria-label="Confluence pages"><ul class="page-tree-list">' +
          '<li><button class="page-link is-selected" type="button" aria-current="page"><span class="page-link-title">Spec</span></button><ul>' +
          '<li><button class="page-link" type="button"><span class="page-link-title">Rights</span><span class="pill tone-accent">Changed</span></button>' +
          '<ul><li><button class="page-link" type="button"><span class="page-link-title">Deputies</span></button></li></ul></li>' +
          '<li><button class="page-link" type="button"><span class="page-link-title">Limit</span></button></li></ul></li></ul></nav>' +
          '<div class="page-pane"><div class="card-actions"><button class="button button-small" type="button">Edit</button>' +
          '<button class="button button-primary button-small" type="button" disabled="">Push to Confluence</button>' +
          '<button class="button button-quiet button-small" type="button">Open in Confluence</button></div>' +
          '<p class="form-error" role="alert" hidden=""></p>' +
          '<div class="page-reader-scroll" role="region" tabindex="0" aria-label="Spec"><article class="markdown-body"><h1>Spec</h1>\n<p>The goal.</p>\n</article></div>' +
          '</div></div></section>',
      ),
    );
  });

  it('show the page that the user chooses, and open its links and itself in the browser', async () => {
    const { devaim } = await openPages({
      copies: { '103': '# Deputies\n\n![Flow](../media/103/flow.png) [Legal](https://example.com/legal)\n' },
    });

    await click(findPage('Deputies'));
    await click(screen.getByRole('link', { name: 'Legal' }));
    await click(findButton('Open in Confluence'));

    expect({
      pages: describePages(),
      image: screen
        .getByAltText('Flow')
        .getAttribute('src')
        ?.replace(/\?version=\d+$/, ''),
      opened: devaim.openExternal.mock.calls,
      isFocusKept: document.activeElement === findButton('Open in Confluence'),
    }).toEqual({
      pages: ['Spec', 'Rights', '[DeputiesChanged]', 'Limit'],
      image: 'file:///worktrees/one/.devaim/confluence/media/103/flow.png',
      opened: [['https://example.com/legal'], ['https://acme.atlassian.net/wiki/spaces/P/pages/103']],
      isFocusKept: true,
    });
  });

  it('follow what the agent writes in a page, on screen or not, and offer to push or discard it', async () => {
    const { writeAsAgent } = await openPages();
    await click(findPage('Limit'));
    const atFirst = listActions();

    await writeAsAgent('102', AGENT_LIMIT);
    await writeAsAgent('101', '# Rights\n\nDeputies too.\n');

    expect({ atFirst, text: findReader('Limit').textContent, pages: describePages(), actions: listActions() }).toEqual({
      atFirst: ['Edit', 'Open in Confluence'],
      text: 'Limit\nFive a week.\n',
      pages: ['Spec', 'RightsChanged', 'Deputies', '[LimitChanged]'],
      actions: ['Edit', 'Push to Confluence', 'Discard local changes', 'Open in Confluence'],
    });
  });

  it('take the focus from nobody, and leave no copy behind once the project closes', async () => {
    const { devaim, close, queryClient, writeAsAgent } = await openPages({ copies: { '100': '# Spec\n\nMine.\n' } });

    await writeAsAgent('100', COPIES['100']);
    const focused = document.activeElement;
    await close();

    expect({ focused, copy: queryClient.getQueryData(confluenceTreeQuery(devaim, PROJECT.id).queryKey) }).toEqual({
      focused: document.body,
      copy: undefined,
    });
  });

  it('are read each time the tab shows, and not while it is hidden', async () => {
    const { devaim, show, files } = await openPages();
    const countReads = () => [devaim.readConfluenceTree.mock.calls.length, devaim.readDevaimFile.mock.calls.length];
    const atFirst = countReads();

    await show(false);
    files['100'] = '# Spec\n\nMissed by the watcher.\n';
    devaim.emit('devaimFileChanged', { projectId: PROJECT.id, fileName: 'confluence/pages/102.md', content: AGENT_LIMIT });
    await settle();
    const whileHidden = countReads();
    await show(true);

    expect({ hidden: whileHidden, text: findReader('Spec').textContent, pages: describePages() }).toEqual({
      hidden: atFirst,
      text: 'Spec\nMissed by the watcher.\n',
      pages: ['[SpecChanged]', 'Rights', 'Deputies', 'Limit'],
    });
  });

  it('say that a page in conflict must be discarded first, and offer no push', async () => {
    const conflict = { ...ROOT, children: [generatePageNode({ id: '102', title: 'Limit', version: 2, baseVersion: 1 })] };
    const { host } = await openPages({ root: conflict, copies: { '102': AGENT_LIMIT } });

    await click(findPage('Limit'));

    expect({
      pages: describePages(),
      actions: listActions(),
      tone: within(findPage('Limit')).getByText('Conflict').className,
      reason: findButton('Push to Confluence').title,
      warning: describeWarning('Confluence has a newer version of this page.'),
      issues: await listAxeViolations(host),
    }).toEqual({
      pages: ['Spec', '[LimitConflict]'],
      actions: ['Edit', 'Discard local changes', 'Open in Confluence'],
      tone: 'pill tone-warning',
      reason: 'Confluence has a newer version of this page.',
      warning: [
        'Confluence has a newer version of this page.',
        'Discard your local changes to get it, then apply them again.',
        'Discard local changes',
      ],
      issues: [],
    });
  });

  it.each([
    { url: 'https://acme.atlassian.net/wiki/spaces/P/pages/102', actions: ['Edit', 'Discard local changes', 'Open in Confluence'] },
    { url: '', actions: ['Edit', 'Discard local changes'] },
  ])('say that a page left Confluence with local changes, and offer no push, with the address "$url"', async ({ url, actions }) => {
    const root = { ...ROOT, children: [generatePageNode({ id: '102', title: 'Limit', url, hasLeft: true })] };
    const { host } = await openPages({ root, copies: { '102': AGENT_LIMIT } });

    await click(findPage('Limit'));

    expect({
      pages: describePages(),
      actions: listActions(),
      tone: within(findPage('Limit')).getByText('Left').className,
      reason: findButton('Push to Confluence').title,
      warning: describeWarning('devaim no longer finds this page under the linked Confluence page.'),
      text: findReader('Limit').textContent,
      issues: await listAxeViolations(host),
    }).toEqual({
      pages: ['Spec', '[LimitLeft]'],
      actions,
      tone: 'pill tone-warning',
      reason: 'devaim no longer finds this page under the linked Confluence page.',
      warning: [
        'devaim no longer finds this page under the linked Confluence page.',
        'Copy the text that you want to keep, then discard your local changes.',
        'Discard local changes',
      ],
      text: 'Limit\nFive a week.\n',
      issues: [],
    });
  });

  it('say that a page is not copied when its file is missing, and that the page on screen left Confluence', async () => {
    const { copy } = await openPages({ copies: { '101': null } });
    await click(findPage('Rights'));
    const missing = findReader('Rights').textContent;

    copy.root = { ...ROOT, children: [] };
    await click(findButton('Sync now'));
    const gone = screen.queryByText(PAGE_GONE) !== null;
    const isFocusKept = document.activeElement === findButton('Sync now');
    const pagesOnceGone = describePages();
    await click(findPage('Spec'));

    expect({ missing, gone, isFocusKept, pagesOnceGone, text: findReader('Spec').textContent }).toEqual({
      missing: 'This page is not copied yet. Sync again.',
      gone: true,
      isFocusKept: true,
      pagesOnceGone: ['Spec'],
      text: 'Spec\nThe goal.\n',
    });
  });

  it('give the focus to the title when the page that the user reads with the keyboard goes', async () => {
    const { copy, devaim } = await openPages();
    await click(findPage('Limit'));
    findReader('Limit').focus();
    copy.root = { ...ROOT, children: [] };

    devaim.emit('confluenceImagesChanged', { projectId: PROJECT.id });
    await settle();

    expect({ gone: screen.queryByText(PAGE_GONE) !== null, focused: document.activeElement?.textContent }).toEqual({
      gone: true,
      focused: 'Confluence pages',
    });
  });

  it('leave the focus where it is when the agent writes again the page that the user reads', async () => {
    const { writeAsAgent } = await openPages({ copies: { '102': '# Limit\n\n[Legal](https://example.com/legal)\n' } });
    await click(findPage('Limit'));
    screen.getByRole('link', { name: 'Legal' }).focus();

    await writeAsAgent('102', AGENT_LIMIT);

    expect(document.activeElement?.textContent).not.toBe('Confluence pages');
  });

  it('load the images again as the tab shows, as a file can hold another one', async () => {
    const { show } = await openPages({ copies: { '100': '![Flow](../media/100/flow.png)\n' } });
    const address = screen.getByAltText('Flow').getAttribute('src');

    await show(false);
    await show(true);

    expect(screen.getByAltText('Flow').getAttribute('src')).not.toBe(address);
  });

  it('show an image that the agent draws again, and the new state of its page', async () => {
    const { copy, devaim } = await openPages({ copies: { '100': '![Flow](../media/100/flow.png)\n' } });
    const address = screen.getByAltText('Flow').getAttribute('src');
    copy.root = generatePageNode({ ...ROOT, title: 'Spec once drawn' });

    devaim.emit('confluenceImagesChanged', { projectId: PROJECT.id });
    await settle();

    expect({ isLoadedAgain: screen.getByAltText('Flow').getAttribute('src') !== address, page: describePages()[0] }).toEqual({
      isLoadedAgain: true,
      page: '[Spec once drawnChanged]',
    });
  });

  it('say why the list or a page cannot be read, again at each read, until it can', async () => {
    const treeReads = vi
      .fn<InvokeApi['readConfluenceTree']>()
      .mockRejectedValueOnce(new Error('EACCES: list'))
      .mockRejectedValueOnce(new Error('EACCES: list'));
    const { devaim, show } = await openPages({ calls: { readConfluenceTree: treeReads } });
    const first = screen.getByText('EACCES: list');
    await show(false);
    await show(true);
    const isListErrorNew = screen.getByText('EACCES: list') !== first;
    treeReads.mockResolvedValue({ syncedAt: new Date().toISOString(), root: ROOT });
    await show(false);
    await show(true);
    devaim.readDevaimFile.mockRejectedValueOnce(new Error('EACCES: page')).mockRejectedValueOnce(new Error('EACCES: page'));

    await click(findPage('Rights'));
    const onceFailed = { alerts: readAlerts(), text: findReader('Rights').textContent };
    const firstOfPage = screen.getByText('EACCES: page');
    await show(false);
    await show(true);
    const isPageErrorNew = screen.getByText('EACCES: page') !== firstOfPage;
    await show(false);
    await show(true);

    expect({ isListErrorNew, isPageErrorNew, onceFailed, alerts: readAlerts(), text: findReader('Rights').textContent }).toEqual({
      isListErrorNew: true,
      isPageErrorNew: true,
      onceFailed: { alerts: ['EACCES: page'], text: '' },
      alerts: [],
      text: 'Rights\nTeam leads only.\n',
    });
  });
});

describe('the sync of the Confluence pages', () => {
  it.each([
    { root: null, copyAge: 0, syncs: 1, name: 'never made' },
    { root: ROOT, copyAge: 11 * MINUTE_MS, syncs: 1, name: '11 minutes old' },
    { root: ROOT, copyAge: 9 * MINUTE_MS, syncs: 0, name: '9 minutes old' },
  ])('starts by itself $syncs times as the card opens, on a copy $name, and not as it shows again', async ({ root, copyAge, syncs }) => {
    const { devaim, copy, show } = await openPages({ root, copyAge });
    copy.syncedAt = new Date(Date.now() - 60 * MINUTE_MS).toISOString();

    await show(false);
    await show(true);

    expect({ syncs: devaim.syncConfluence.mock.calls, pages: describePages() }).toEqual({
      syncs: Array.from({ length: syncs }, () => [PROJECT.id]),
      pages: ['[Spec]', 'Rights', 'Deputies', 'Limit'],
    });
  });

  it('starts by itself once the list can be read, after a first read that failed', async () => {
    const readConfluenceTree = vi.fn<InvokeApi['readConfluenceTree']>().mockRejectedValueOnce(new Error('EACCES')).mockResolvedValue(null);
    const { devaim, show } = await openPages({ calls: { readConfluenceTree } });
    const onceFailed = devaim.syncConfluence.mock.calls.length;

    await show(false);
    await show(true);

    expect([onceFailed, devaim.syncConfluence.mock.calls.length]).toEqual([0, 1]);
  });

  it('says that no page is copied yet during the first one, then how long ago it was, as time goes by', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const syncs = answerWhenTold<[string], ConfluenceTree | null>();
    const { copy } = await openPages({ root: null, calls: { syncConfluence: syncs.call } });
    const during = { state: readState(), list: findList().textContent, isPageGone: screen.queryByText(PAGE_GONE) !== null };

    Object.assign(copy, { root: ROOT, syncedAt: new Date().toISOString() });
    syncs.answers[0]?.resolve({ syncedAt: copy.syncedAt, root: ROOT });
    await settle();
    const onceMade = readState();
    vi.advanceTimersByTime(3 * MINUTE_MS);
    await nextTick();

    expect({ during, onceMade, later: readState(), news: readNews() }).toEqual({
      during: { state: 'Syncing…', list: 'No page copied yet.', isPageGone: false },
      onceMade: 'Synced just now',
      later: 'Synced 3 minutes ago',
      news: '',
    });
  });

  it('says why it failed until one works, then how old the new copy is, and keeps the pages', async () => {
    const { devaim } = await openPages({ copyAge: 9 * MINUTE_MS });
    const atFirst = readState();
    devaim.syncConfluence.mockRejectedValueOnce(new Error('Confluence answered 500'));

    await click(findButton('Sync now'));
    const onceFailed = { state: readState(), pages: describePages() };
    await click(findButton('Sync now'));

    expect({ atFirst, onceFailed, state: readState() }).toEqual({
      atFirst: 'Synced 9 minutes ago',
      onceFailed: { state: 'Sync failed: Confluence answered 500', pages: ['[Spec]', 'Rights', 'Deputies', 'Limit'] },
      state: 'Synced just now',
    });
  });

  it.each([
    { state: 'changed', baseVersion: 2 },
    { state: 'in conflict', baseVersion: 1 },
  ])('runs alone: nothing else starts meanwhile on a page $state, and the user can go on reading', async ({ baseVersion }) => {
    const root = { ...ROOT, children: [generatePageNode({ id: '102', title: 'Limit', version: 2, baseVersion })] };
    const syncs = answerWhenTold<[string], ConfluenceTree | null>();
    const { devaim } = await openPages({ root, copies: { '102': AGENT_LIMIT }, calls: { syncConfluence: syncs.call } });
    await click(findPage('Limit'));

    await click(findButton('Sync now'));
    for (const name of ['Sync now', 'Push to Confluence', 'Discard local changes']) await click(findButton(name));
    const calls = [devaim.syncConfluence, devaim.pushConfluencePage, devaim.discardConfluenceChanges].map(({ mock }) => mock.calls.length);
    const actions = listActions();
    const isSyncOff = findButton('Sync now').getAttribute('aria-disabled');
    await click(findPage('Spec'));

    expect({ calls, isSyncOff, actions, text: findReader('Spec').textContent }).toEqual({
      calls: [1, 0, 0],
      isSyncOff: 'true',
      actions: ['Edit', 'Open in Confluence'],
      text: 'Spec\nThe goal.\n',
    });
  });
});

describe('Sync now', () => {
  it.each([
    { action: 'Sync now', isTurning: true },
    { action: 'Push to Confluence', isTurning: false },
    { action: 'Discard local changes', isTurning: false },
  ])('waits while $action runs, and turns its arrow only while the pages are copied', async ({ action, isTurning }) => {
    await openPages({
      copies: { '102': AGENT_LIMIT },
      calls: {
        syncConfluence: answerWhenTold<[string], ConfluenceTree | null>().call,
        pushConfluencePage: answerWhenTold<[string, string], ConfluenceTree | null>().call,
        discardConfluenceChanges: answerWhenTold<[string, string], ConfluenceTree | null>().call,
      },
    });
    await click(findPage('Limit'));

    await click(findButton(action));

    const syncNow = findButton('Sync now');
    expect({ isUnavailable: syncNow.getAttribute('aria-disabled'), isTurning: syncNow.classList.contains('is-turning') }).toEqual({
      isUnavailable: 'true',
      isTurning,
    });
  });
});

describe('the form to link a root page', () => {
  const UNLINKED = { ...PROJECT, confluencePageId: null };
  const findAddress = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Confluence page URL' });

  it.each([
    {
      language: 'en',
      hint: 'Link the root page of the investigation. devaim copies it and its subpages for the agent.',
      button: 'Link page',
    },
    {
      language: 'fr',
      hint: "Liez la page racine de l'investigation. devaim la copie, avec ses sous-pages, pour l'agent.",
      button: 'Lier la page',
    },
  ] as const)('is all that the card of a project without one holds, in $language', async ({ language, hint, button }) => {
    const { host, devaim } = await openPages({ project: UNLINKED, language });

    expect({
      hint: screen.queryByText(hint) !== null,
      buttons: screen.getAllByRole('button').map(({ textContent }) => textContent),
      reads: devaim.readConfluenceTree.mock.calls,
      issues: await listAxeViolations(host),
    }).toEqual({ hint: true, buttons: [button], reads: [], issues: [] });
  });

  it('says why an address is refused, again each time, then links the page and copies it once', async () => {
    const links = answerWhenTold<[string, ProjectChanges], Project>();
    const syncs = answerWhenTold<[string], ConfluenceTree | null>();
    const { devaim, copy } = await openPages({
      project: UNLINKED,
      root: null,
      calls: { updateProject: links.call, syncConfluence: syncs.call },
    });
    const submits: boolean[] = [];
    const recordSubmit = (event: Event) => submits.push(event.defaultPrevented);
    document.addEventListener('submit', recordSubmit);
    onTestFinished(() => {
      document.removeEventListener('submit', recordSubmit);
    });
    devaim.updateProject.mockRejectedValueOnce(new Error('Not a page')).mockRejectedValueOnce(new Error('Not a page'));
    await userEvent.type(findAddress(), 'https://example.com/{Enter}');
    await settle();
    const first = screen.getByText('Not a page');
    await click(findButton('Link page'));
    const isErrorNew = screen.getByText('Not a page') !== first;

    await userEvent.type(findAddress(), 'wiki');
    await userEvent.dblClick(findButton('Link page'));
    const isLinkOff = findButton('Link page').getAttribute('aria-disabled');
    links.answers[0]?.resolve({ ...PROJECT });
    await settle();
    Object.assign(copy, { root: ROOT });
    for (const answer of syncs.answers) answer.resolve({ syncedAt: copy.syncedAt, root: ROOT });
    await settle();

    expect({
      isErrorNew,
      isLinkOff,
      isPageKept: submits.every((isPrevented) => isPrevented),
      links: devaim.updateProject.mock.calls.slice(2),
      syncs: devaim.syncConfluence.mock.calls.length,
      pages: describePages(),
      focused: document.activeElement?.textContent,
    }).toEqual({
      isErrorNew: true,
      isLinkOff: 'true',
      isPageKept: true,
      links: [[PROJECT.id, { confluencePageUrl: 'https://example.com/wiki' }]],
      syncs: 1,
      pages: ['[Spec]', 'Rights', 'Deputies', 'Limit'],
      focused: 'Confluence pages',
    });
  });

  it('leaves the focus where the user put it while the page is linked', async () => {
    const links = answerWhenTold<[string, ProjectChanges], Project>();
    await openPages({ project: UNLINKED, calls: { updateProject: links.call } });
    await userEvent.type(findAddress(), 'https://example.com/wiki{Enter}');

    findAddress().blur();
    links.answers[0]?.resolve(PROJECT);
    await settle();

    expect({ focused: document.activeElement, pages: describePages() }).toEqual({
      focused: document.body,
      pages: ['[Spec]', 'Rights', 'Deputies', 'Limit'],
    });
  });

  it('comes back when the page could not be copied, and stays until one is', async () => {
    const { devaim, copy } = await openPages({
      root: null,
      calls: { syncConfluence: () => Promise.reject(new Error('Confluence answered 404')) },
    });
    const onceFailed = { state: readState(), hasList: screen.queryByRole('navigation') !== null };
    await userEvent.type(findAddress(), 'https://example.com/wiki');
    await click(findButton('Sync now'));
    const isAddressKept = findAddress().value === 'https://example.com/wiki';
    devaim.updateProject.mockRejectedValueOnce(new Error('Not a page'));
    await click(findButton('Link page'));
    const onceRefused = readAlerts();
    await click(findButton('Link page'));
    const onceLinked = readAlerts();
    copy.root = ROOT;
    devaim.syncConfluence.mockResolvedValue({ syncedAt: copy.syncedAt, root: ROOT });

    await click(findButton('Link page'));

    expect({
      onceFailed,
      isAddressKept,
      onceRefused,
      onceLinked,
      pages: describePages(),
      hasForm: screen.queryByRole('textbox') !== null,
    }).toEqual({
      onceFailed: { state: 'Sync failed: Confluence answered 404', hasList: false },
      isAddressKept: true,
      onceRefused: ['Not a page'],
      onceLinked: [],
      pages: ['[Spec]', 'Rights', 'Deputies', 'Limit'],
      hasForm: false,
    });
  });
});

describe('a push and a discard', () => {
  it('push the page once the user confirms, say so until it changes again or syncs, and give the focus to Edit', async () => {
    const { devaim, writeAsAgent } = await openPages({ copies: { '102': AGENT_LIMIT } });
    await click(findPage('Limit'));

    await click(findButton('Push to Confluence'));
    const oncePushed = {
      calls: devaim.pushConfluencePage.mock.calls,
      state: readState(),
      pages: describePages(),
      focused: document.activeElement?.textContent,
    };
    await writeAsAgent('102', '# Limit\n\nTen a week.\n');
    const onceChanged = readState();
    await writeAsAgent('102', AGENT_LIMIT);
    await click(findButton('Sync now'));

    expect({ oncePushed, onceChanged, onceSynced: readState() }).toEqual({
      oncePushed: {
        calls: [[PROJECT.id, '102']],
        state: 'Pushed to Confluence.',
        pages: ['Spec', 'Rights', 'Deputies', '[Limit]'],
        focused: 'Edit',
      },
      onceChanged: 'Synced just now',
      onceSynced: 'Synced just now',
    });
  });

  it.each([
    { state: 'changed', baseVersion: 2 },
    { state: 'in conflict', baseVersion: 1 },
  ])('put a page $state back, then sync to get a newer version, and give the focus to Edit', async ({ baseVersion }) => {
    const root = { ...ROOT, children: [generatePageNode({ id: '102', title: 'Limit', version: 2, baseVersion })] };
    const { devaim } = await openPages({ root, copies: { '102': AGENT_LIMIT } });
    await click(findPage('Limit'));

    await click(findButton('Discard local changes'));

    expect({
      calls: devaim.discardConfluenceChanges.mock.calls,
      syncs: devaim.syncConfluence.mock.calls.length,
      text: findReader('Limit').textContent,
      pages: describePages(),
      focused: document.activeElement?.textContent,
    }).toEqual({
      calls: [[PROJECT.id, '102']],
      syncs: 1,
      text: 'Limit\nTo define.\n',
      pages: ['Spec', '[Limit]'],
      focused: 'Edit',
    });
  });

  it('take a page that left Confluence out of the list once its changes are discarded, and give the focus to the title', async () => {
    const root = { ...ROOT, children: [generatePageNode({ id: '102', title: 'Limit', hasLeft: true })] };
    const { copy, devaim } = await openPages({ root, copies: { '102': AGENT_LIMIT } });
    await click(findPage('Limit'));
    copy.root = { ...ROOT, children: [] };

    await click(findButton('Discard local changes'));

    expect({
      calls: devaim.discardConfluenceChanges.mock.calls,
      pages: describePages(),
      gone: screen.queryByText(PAGE_GONE) !== null,
      focused: document.activeElement?.textContent,
    }).toEqual({ calls: [[PROJECT.id, '102']], pages: ['Spec'], gone: true, focused: 'Confluence pages' });
  });

  it('change nothing when the user cancels, and leave the focus on the button', async () => {
    const cancelled = () => Promise.resolve(null);
    const { devaim, writeAsAgent } = await openPages({
      copies: { '102': AGENT_LIMIT },
      calls: { pushConfluencePage: cancelled, discardConfluenceChanges: cancelled },
    });
    await click(findPage('Limit'));

    const focused = [];
    for (const name of ['Push to Confluence', 'Discard local changes']) {
      await click(findButton(name));
      focused.push(document.activeElement?.textContent);
    }

    const pages = describePages();
    await click(findButton('Push to Confluence'));
    await writeAsAgent('102', COPIES['102']);

    expect({ focused, pages, syncs: devaim.syncConfluence.mock.calls, onceBackAsSynced: readState() }).toEqual({
      focused: ['Push to Confluence', 'Discard local changes'],
      onceBackAsSynced: 'Synced just now',
      pages: ['Spec', 'Rights', 'Deputies', '[LimitChanged]'],
      syncs: [],
    });
  });

  it('start once on a double click, and leave the focus where the user put it meanwhile', async () => {
    const pushes = answerWhenTold<[string, string], ConfluenceTree | null>();
    await openPages({ copies: { '102': AGENT_LIMIT }, calls: { pushConfluencePage: pushes.call } });
    await click(findPage('Limit'));
    await userEvent.dblClick(findButton('Push to Confluence'));
    await settle();

    findPage('Rights').focus();
    pushes.answers[0]?.resolve({ syncedAt: new Date().toISOString(), root: mapPageTree(ROOT, () => ({ localState: 'synced' })) });
    await settle();

    expect({ pushes: pushes.answers.length, focused: document.activeElement?.textContent }).toEqual({ pushes: 1, focused: 'Rights' });
  });

  it.each([
    { action: 'Push to Confluence', method: 'pushConfluencePage' },
    { action: 'Discard local changes', method: 'discardConfluenceChanges' },
  ] as const)('$action says why it failed, on its page only, until the next action', async ({ action, method }) => {
    const { devaim } = await openPages({ copies: { '102': AGENT_LIMIT } });
    devaim[method].mockRejectedValueOnce(new Error('Confluence answered 409'));
    await click(findPage('Limit'));

    await click(findButton(action));
    const onceFailed = readAlerts();
    await click(findPage('Spec'));
    const elsewhere = readAlerts();
    await click(findPage('Limit'));
    const back = readAlerts();
    await click(findButton('Sync now'));

    expect({ onceFailed, elsewhere, back, onceSynced: readAlerts(), actions: listActions() }).toEqual({
      onceFailed: ['Confluence answered 409'],
      elsewhere: [],
      back: ['Confluence answered 409'],
      onceSynced: [],
      actions: ['Edit', 'Push to Confluence', 'Discard local changes', 'Open in Confluence'],
    });
  });
});

describe('the editor of a Confluence page', () => {
  it('stores a pasted image with its page, shows it, and says why another one is refused', async () => {
    const { devaim } = await openPages({
      calls: {
        createConfluencePageImage: (_projectId, pageId, { name }) =>
          name === 'notes.png' ? Promise.reject(new Error('Not an image')) : Promise.resolve(`../media/${pageId}/${name}`),
      },
    });
    await click(findPage('Limit'));
    await click(findButton('Edit'));

    await pasteImages('Limit', 'flow.png', 'notes.png');

    expect({
      asked: devaim.createConfluencePageImage.mock.calls.map(([projectId, pageId, { name }]) => [projectId, pageId, name]),
      addresses: [...screen.getByRole('textbox', { name: 'Limit' }).querySelectorAll('img')].map((image) => image.getAttribute('src')),
      alerts: readAlerts(),
    }).toEqual({
      asked: [
        [PROJECT.id, '102', 'flow.png'],
        [PROJECT.id, '102', 'notes.png'],
      ],
      addresses: ['file:///worktrees/one/.devaim/confluence/media/102/flow.png'],
      alerts: ['Not an image'],
    });
  });

  it('stays with its text when the page leaves Confluence, says so, and goes with the next page', async () => {
    const { copy, host } = await openPages();
    await typeDraft('Limit');
    const atFirst = { warnings: readWarnings(), statuses: screen.getAllByRole('status').length };
    copy.root = { ...ROOT, children: [] };

    await click(findButton('Sync now'));
    const onceGone = {
      alerts: readAlerts(),
      warnings: readWarnings(),
      statuses: screen.getAllByRole('status').length,
      text: screen.getByRole('textbox', { name: 'Limit' }).textContent,
      pages: describePages(),
      actions: listActions(),
      issues: await listAxeViolations(host),
    };
    await click(findPage('Spec'));

    expect({ atFirst, onceGone, alerts: readAlerts(), text: findReader('Spec').textContent }).toEqual({
      // The region is there before its message, so a screen reader says it.
      atFirst: { warnings: [], statuses: onceGone.statuses },
      onceGone: {
        statuses: onceGone.statuses,
        alerts: [],
        warnings: [
          'devaim no longer finds this page under the linked Confluence page. If you change it here, the next sync lists it again.',
        ],
        text: 'DraftLimitTo define.',
        pages: ['Spec'],
        actions: [],
        issues: [],
      },
      alerts: [],
      text: 'Spec\nThe goal.\n',
    });
  });

  it('keeps the focus in the text when the page leaves Confluence', async () => {
    const { copy, devaim } = await openPages();
    await typeDraft('Limit');
    copy.root = { ...ROOT, children: [] };

    devaim.emit('confluenceImagesChanged', { projectId: PROJECT.id });
    await settle();

    expect({ warnings: readWarnings().length, focused: document.activeElement }).toEqual({
      warnings: 1,
      focused: screen.getByRole('textbox', { name: 'Limit' }),
    });
  });

  it('gives the focus to its first button when the agent takes back the change to discard', async () => {
    const { writeAsAgent } = await openPages({ copies: { '102': AGENT_LIMIT } });
    await click(findPage('Limit'));
    await click(findButton('Edit'));
    findButton('Discard local changes').focus();

    await writeAsAgent('102', COPIES['102']);

    expect(document.activeElement?.textContent).toBe('Done editing');
  });

  it('pushes nothing when another page opened during the save, and shows that page as it is by then', async () => {
    const writes = answerWhenTold<[string, string, string], undefined>();
    const { devaim, writeAsAgent } = await openPages({
      copies: { '101': '# Rights\n\nMine.\n', '102': AGENT_LIMIT },
      calls: { writeDevaimFile: writes.call },
    });
    await typeDraft('Limit');

    await click(findPage('Rights'));
    await click(findButton('Push to Confluence'));
    await writeAsAgent('101', COPIES['101']);
    writes.answers[0]?.resolve(undefined);
    await settle();

    expect({ pushes: devaim.pushConfluencePage.mock.calls, page: describePages()[1], actions: listActions() }).toEqual({
      pushes: [],
      page: '[Rights]',
      actions: ['Edit', 'Open in Confluence'],
    });
  });

  it('gives way to the page that the user chose last, when a slow save ends late', async () => {
    const writes = answerWhenTold<[string, string, string], undefined>();
    const { files } = await openPages({
      calls: {
        writeDevaimFile: async (projectId, fileName, content) => {
          await writes.call(projectId, fileName, content);
          files['102'] = content;
        },
      },
    });
    await typeDraft('Limit');
    await click(findPage('Rights'));
    screen.getByRole('textbox', { name: 'Limit' }).focus();
    await userEvent.paste('More ');
    await click(findPage('Spec'));
    writes.answers[0]?.resolve(undefined);
    await settle();
    await click(findPage('Deputies'));

    writes.answers[1]?.resolve(undefined);
    await settle();

    expect({ saves: writes.answers.length, pages: describePages() }).toEqual({
      saves: 2,
      pages: ['Spec', 'Rights', '[Deputies]', 'LimitChanged'],
    });
  });

  it('opens and closes with the same button, which keeps the focus, and shows what the user typed', async () => {
    const { host, files } = await openPages();
    await typeDraft('Limit');
    const inEditor = {
      title: screen.queryByText('.devaim/confluence/pages/102.md') !== null,
      issues: await listAxeViolations(host),
    };

    await click(findButton('Done editing'));

    expect({ inEditor, isEditing: isEditing(), file: files['102'], text: findReader('Limit').textContent, pages: describePages() }).toEqual(
      {
        inEditor: { title: true, issues: [] },
        isEditing: false,
        file: '# DraftLimit\n\nTo define.\n',
        text: 'DraftLimit\nTo define.\n',
        pages: ['Spec', 'Rights', 'Deputies', '[LimitChanged]'],
      },
    );
    expect(document.activeElement).toBe(findButton('Edit'));
  });

  it.each([
    { action: 'Push to Confluence', method: 'pushConfluencePage' },
    { action: 'Discard local changes', method: 'discardConfluenceChanges' },
  ] as const)(
    'saves the text and shows the page behind the question of $action, asked once on a double click',
    async ({ action, method }) => {
      const answers = answerWhenTold<[string, string], ConfluenceTree | null>();
      const { files } = await openPages({ copies: { '102': AGENT_LIMIT }, calls: { [method]: answers.call } });
      await typeDraft('Limit');

      await userEvent.dblClick(findButton(action));
      await settle();

      expect({ calls: answers.call.mock.calls, file: files['102'], text: findReader('Limit').textContent, isEditing: isEditing() }).toEqual(
        {
          calls: [[PROJECT.id, '102']],
          file: '# DraftLimit\n\nFive a week.\n',
          text: 'DraftLimit\nFive a week.\n',
          isEditing: false,
        },
      );
    },
  );

  it.each(['Done editing', 'Push to Confluence', 'Discard local changes', 'Rights'])(
    'stays on %s while the user must choose a version, and says so',
    async (name) => {
      const { devaim, files, writeAsAgent } = await openPages();
      await typeDraft('Limit');
      await writeAsAgent('102', AGENT_LIMIT);

      await click(screen.getByRole('button', { name }));

      expect({
        alerts: readAlerts(),
        text: screen.getByRole('textbox', { name: 'Limit' }).textContent,
        file: files['102'],
        pages: describePages(),
        calls: [...devaim.pushConfluencePage.mock.calls, ...devaim.discardConfluenceChanges.mock.calls],
      }).toEqual({
        alerts: [AGENT_HINT],
        text: 'DraftLimitTo define.',
        file: AGENT_LIMIT,
        pages: ['Spec', 'Rights', 'Deputies', '[LimitChanged]'],
        calls: [],
      });
    },
  );

  it('saves the text before the other page shows, even when the user clicks two of them', async () => {
    const { files } = await openPages();
    await typeDraft('Limit');

    await userEvent.click(findPage('Rights'));
    await click(findPage('Deputies'));

    expect({ file: files['102'], pages: describePages(), text: findReader('Deputies').textContent }).toEqual({
      file: '# DraftLimit\n\nTo define.\n',
      pages: ['Spec', 'Rights', '[Deputies]', 'LimitChanged'],
      text: 'Deputies\nAsk Legal.\n',
    });
  });

  it('opens with the card on the page whose text could not be saved, and saves it', async () => {
    localStorage.setItem(
      `unsavedText:${PROJECT.id}/confluence/pages/103.md`,
      JSON.stringify({ markdown: '# Deputies\n\nMine.\n', base: COPIES['103'] }),
    );

    const { files } = await openPages();
    const text = screen.getByRole('textbox', { name: 'Deputies' }).textContent;
    await click(findButton('Done editing'));

    expect({ text, file: files['103'], pages: describePages() }).toEqual({
      text: 'DeputiesMine.',
      file: '# Deputies\n\nMine.\n',
      pages: ['Spec', 'Rights', '[DeputiesChanged]', 'Limit'],
    });
  });

  it('says why the page cannot be read in its own bar only', async () => {
    const { devaim } = await openPages();
    await click(findPage('Limit'));
    devaim.readDevaimFile.mockRejectedValue(new Error('EACCES'));

    await click(findButton('Edit'));

    expect({ alerts: readAlerts(), hasReason: screen.queryByText('Could not open the file: EACCES') !== null }).toEqual({
      alerts: [],
      hasReason: true,
    });
  });
});
