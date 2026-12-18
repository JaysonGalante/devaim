import { QueryClient, type QueryKey } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { confluencePageQuery, confluenceTreeQuery, readConfluenceTree, syncConfluence } from '#renderer/confluence/index.ts';
import { connectProjects } from '#renderer/projects/application/queries.ts';
import { devaimFileQuery, projectsQuery } from '#renderer/projects/index.ts';
import { accountsQuery, settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import { type ConfluenceTree, type FigmaLink, INVOKE_METHODS, type InvokeApi, type Project, type Settings } from '#shared/contract';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generatePageNode } from '#test-support/generators/page-node.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { changeSettingsExcept, generateAccounts, generateSettings } from '#test-support/generators/settings.ts';
import { type DesignData, connectDesign, figmaLinksQuery, figmaMockupsQuery, readFigmaLinks, readFigmaMockups } from './queries.ts';

type Gateway = DesignData['design'];

const fileLink: FigmaLink = { fileKey: 'AbC123', nodeId: null, url: 'https://www.figma.com/design/AbC123/Shop' };
const frameLink: FigmaLink = { fileKey: 'AbC123', nodeId: '1:2', url: 'https://www.figma.com/design/AbC123/Shop?node-id=1-2' };
const tree: ConfluenceTree = {
  syncedAt: '2026-12-18T10:00:00.000Z',
  root: generatePageNode({ id: '101', children: [generatePageNode({ id: '102' })] }),
};

function setUpDesign(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: DesignData = { queryClient, design: devaim };
  return { devaim, queryClient, data };
}

// Fills the keys of design, and keys of the other contexts, so a test sees which ones the watcher marks stale. The
// settings, the accounts and the projects hold what `sources` gives, or a marker.
function seedEveryKey(
  queryClient: QueryClient,
  devaim: FakeDevaim,
  sources: { settings?: Settings; accounts?: unknown; projects?: Project[] },
) {
  const keys: Record<string, QueryKey> = {
    linksOne: figmaLinksQuery(devaim, 'project-1').queryKey,
    linksTwo: figmaLinksQuery(devaim, 'project-2').queryKey,
    mockupsFile: figmaMockupsQuery(devaim, fileLink).queryKey,
    mockupsFrame: figmaMockupsQuery(devaim, frameLink).queryKey,
    treeOne: confluenceTreeQuery(devaim, 'project-1').queryKey,
    pageOne101: confluencePageQuery(devaim, 'project-1', '101').queryKey,
    issueOne: devaimFileQuery(devaim, 'project-1', 'issue.md').queryKey,
    settings: settingsQuery(devaim).queryKey,
    accounts: accountsQuery(devaim).queryKey,
    projects: projectsQuery(devaim).queryKey,
  };
  const seeded: Record<string, unknown> = {
    ...Object.fromEntries(Object.keys(keys).map((name) => [name, { seeded: name }])),
    treeOne: tree,
    issueOne: '# Issue',
    ...sources,
  };
  for (const [name, key] of Object.entries(keys)) queryClient.setQueryData(key, seeded[name]);
  return {
    listStale: () =>
      Object.entries(keys)
        .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
        .map(([name]) => name)
        .sort(),
  };
}

function listCalledMethods(devaim: FakeDevaim): string[] {
  return INVOKE_METHODS.filter((method) => devaim[method].mock.calls.length > 0);
}

const READS = [
  {
    read: 'figmaLinksQuery',
    method: 'listFigmaLinks',
    options: (design: Gateway) => figmaLinksQuery(design, 'project-1'),
    run: (data: DesignData) => readFigmaLinks(data, 'project-1'),
    args: ['project-1'],
  },
  {
    read: 'figmaMockupsQuery',
    method: 'fetchFigmaMockups',
    options: (design: Gateway) => figmaMockupsQuery(design, frameLink),
    run: (data: DesignData) => readFigmaMockups(data, frameLink),
    args: [frameLink],
  },
] as const;

describe('the Figma mockups of a project', () => {
  it.each(READS)('$read reads through $method, with its arguments, each time it is asked for', async ({ method, options, args }) => {
    const answer = vi.fn().mockResolvedValueOnce({ answer: 'first' }).mockResolvedValueOnce({ answer: 'second' });
    const { devaim, queryClient } = setUpDesign({ [method]: answer });

    const read = [await queryClient.query(options(devaim) as never), await queryClient.query(options(devaim) as never)];

    expect(read).toEqual([{ answer: 'first' }, { answer: 'second' }]);
    expect(answer.mock.calls).toEqual([args, args]);
  });

  it.each(READS)(
    'is read by the old window for each call, even while an earlier one is still running, and written: $read',
    async ({ method, options, run, args }) => {
      const answer = vi.fn().mockResolvedValueOnce({ answer: 'first' }).mockResolvedValueOnce({ answer: 'second' });
      const { devaim, queryClient, data } = setUpDesign({ [method]: answer });

      const read = await Promise.all([run(data), run(data)]);

      expect(read).toEqual([{ answer: 'first' }, { answer: 'second' }]);
      expect(answer.mock.calls).toEqual([args, args]);
      expect(queryClient.getQueryData(options(devaim).queryKey as QueryKey)).toEqual({ answer: 'second' });
    },
  );

  it('keeps apart the links of each project and the mockups of each file or frame, whatever the address of the link', async () => {
    const { devaim, queryClient, data } = setUpDesign({
      listFigmaLinks: (projectId) => Promise.resolve([{ ...fileLink, url: projectId }]),
      fetchFigmaMockups: (link) => Promise.resolve({ fileName: link.url, frames: [] }),
    });

    await Promise.all([readFigmaLinks(data, 'project-1'), readFigmaLinks(data, 'project-2'), readFigmaMockups(data, fileLink)]);
    await readFigmaMockups(data, frameLink);
    await readFigmaMockups(data, { ...frameLink, url: 'https://www.figma.com/file/AbC123?node-id=1:2' });

    expect([
      queryClient.getQueryData(figmaLinksQuery(devaim, 'project-1').queryKey)?.[0]?.url,
      queryClient.getQueryData(figmaLinksQuery(devaim, 'project-2').queryKey)?.[0]?.url,
      queryClient.getQueryData(figmaMockupsQuery(devaim, fileLink).queryKey)?.fileName,
      queryClient.getQueryData(figmaMockupsQuery(devaim, frameLink).queryKey)?.fileName,
    ]).toEqual(['project-1', 'project-2', fileLink.url, 'https://www.figma.com/file/AbC123?node-id=1:2']);
  });
});

describe('the Figma mockups that the files of the project, its Confluence pages and the Figma token decide', () => {
  const settings = generateSettings();
  const accounts = generateAccounts();
  const projects = [generateProject({ id: 'project-1' }), generateProject({ id: 'project-2' })];
  const [first, second] = projects as [Project, Project];

  function setUpWatcher(
    before: Project[] = projects,
    calls: Partial<InvokeApi> = {},
    seeded: { accounts?: unknown; treeOne?: unknown } = {},
  ) {
    const { devaim, queryClient } = setUpDesign(calls);
    const keys = seedEveryKey(queryClient, devaim, { settings, accounts, projects: before, ...seeded });
    const stopProjects = connectProjects({ queryClient, projects: devaim });
    const stopDesign = connectDesign({ queryClient, settings: devaim, projects: devaim });
    const disconnect = () => {
      stopDesign();
      stopProjects();
    };
    return { devaim, queryClient, keys, disconnect };
  }

  it.each([
    { change: 'worktree moved', after: [{ ...first, worktreePath: '/worktrees/moved' }, second], stale: ['linksOne'] },
    { change: 'issue renamed', after: [{ ...first, issue: { ...first.issue, title: 'Another title' } }, second], stale: [] },
    { change: 'another page linked', after: [first, { ...second, confluencePageId: '202' }], stale: [] },
    { change: 'project added', before: [first], after: [second, first], stale: [] },
    { change: 'project deleted', after: [second], stale: [] },
  ])('marks stale the links of the project whose worktree moved, with no call: $change', ({ before, after, stale }) => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher(before);

    queryClient.setQueryData(projectsQuery(devaim).queryKey, after);
    disconnect();

    expect(keys.listStale()).toEqual(stale);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it.each([
    { fileName: 'issue.md', projectId: 'project-1', stale: ['linksOne'] },
    { fileName: 'investigation.md', projectId: 'project-1', stale: ['linksOne'] },
    { fileName: 'decisions.md', projectId: 'project-1', stale: ['linksOne'] },
    { fileName: 'dri-status.json', projectId: 'project-1', stale: ['linksOne'] },
    { fileName: 'confluence/pages/101.md', projectId: 'project-1', stale: ['linksOne'] },
    { fileName: 'decisions.md', projectId: 'project-2', stale: ['linksTwo'] },
    { fileName: 'brief.md', projectId: 'project-1', stale: [] },
    { fileName: 'reviews/functional-review.md', projectId: 'project-1', stale: [] },
  ])('marks stale the links of the project when devaimFileChanged changes $fileName of $projectId', ({ fileName, projectId, stale }) => {
    const { devaim, keys, disconnect } = setUpWatcher();

    devaim.emit('devaimFileChanged', { projectId, fileName, content: 'https://www.figma.com/design/XyZ789/Checkout' });
    disconnect();

    expect(keys.listStale()).toEqual(stale);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it('marks nothing when a file it reads is written again unchanged', () => {
    const { devaim, keys, disconnect } = setUpWatcher();

    devaim.emit('devaimFileChanged', { projectId: 'project-1', fileName: 'issue.md', content: '# Issue' });
    disconnect();

    expect(keys.listStale()).toEqual([]);
  });

  const withPage = (page: ReturnType<typeof generatePageNode>, parent = tree.root) => ({
    ...tree,
    root: { ...tree.root, children: parent === tree.root ? [...tree.root.children, page] : [{ ...parent, children: [page] }] },
  });
  const [child] = tree.root.children as [ReturnType<typeof generatePageNode>];
  it.each([
    { change: 'synced again with the same pages', after: { ...tree, syncedAt: '2026-12-18T11:00:00.000Z' }, stale: ['linksOne'] },
    { change: 'a page added', after: withPage(generatePageNode({ id: '103' })), stale: ['linksOne'] },
    { change: 'a page added under a page', after: withPage(generatePageNode({ id: '104' }), child), stale: ['linksOne'] },
    {
      change: 'the pages in another order',
      after: { ...tree, root: { ...child, children: [{ ...tree.root, children: [] }] } },
      stale: ['linksOne'],
    },
    { change: 'every page gone', after: null, stale: ['linksOne'] },
    { change: 'a page edited', after: { ...tree, root: { ...tree.root, localState: 'changed' as const } }, stale: [] },
    { change: 'a page pushed', after: { ...tree, root: { ...tree.root, title: 'Spec v2', version: 4, baseVersion: 4 } }, stale: [] },
  ])('marks stale the links of the project whose copy of Confluence is synced again or whose pages change: $change', ({ after, stale }) => {
    const { keys, disconnect, queryClient, devaim } = setUpWatcher();

    queryClient.setQueryData(confluenceTreeQuery(devaim, 'project-1').queryKey, after);
    disconnect();

    expect(keys.listStale()).toEqual(stale);
  });

  it('marks stale the links of a project whose copy of Confluence is synced for the first time', () => {
    const { keys, disconnect, queryClient, devaim } = setUpWatcher(projects, {}, { treeOne: null });

    queryClient.setQueryData(confluenceTreeQuery(devaim, 'project-1').queryKey, tree);
    disconnect();

    expect(keys.listStale()).toEqual(['linksOne']);
  });

  it('marks stale the links of a project whose copy of Confluence a sync copies again, with the same pages', async () => {
    const synced = { ...tree, syncedAt: '2026-12-18T11:00:00.000Z' };
    const { keys, disconnect, queryClient, devaim } = setUpWatcher(projects, { syncConfluence: () => Promise.resolve(synced) });

    await syncConfluence({ queryClient, confluence: devaim }, 'project-1');
    disconnect();

    expect(keys.listStale().filter((name) => name.startsWith('links'))).toEqual(['linksOne']);
  });

  it('marks stale the links of a project whose copy of Confluence is read for the first time', async () => {
    const { keys, disconnect, queryClient, devaim } = setUpWatcher(projects, { readConfluenceTree: () => Promise.resolve(tree) });

    await readConfluenceTree({ queryClient, confluence: devaim }, 'project-2');
    disconnect();

    expect(keys.listStale()).toEqual(['linksTwo']);
  });

  it.each([
    {
      change: 'Figma token saved',
      settings: { ...settings, savedSecrets: { ...settings.savedSecrets, figmaToken: true } },
      stale: ['mockupsFile', 'mockupsFrame'],
    },
    { change: 'Trello token saved', settings: { ...settings, savedSecrets: { ...settings.savedSecrets, trelloToken: true } }, stale: [] },
    { change: 'every other field', settings: changeSettingsExcept(settings, ['savedSecrets']), stale: [] },
  ])('marks every mockup stale when the Figma token is saved or removed: $change', ({ settings: changed, stale }) => {
    const { queryClient, keys, disconnect } = setUpWatcher();

    writeSettings(queryClient, changed);
    disconnect();

    expect(keys.listStale()).toEqual(stale);
  });

  it.each([
    {
      change: 'Figma connected',
      accounts: { ...accounts, figma: { isConnected: true, name: 'Ada' } },
      stale: ['mockupsFile', 'mockupsFrame'],
    },
    { change: 'GitHub signed out', accounts: { ...accounts, github: { isInstalled: true, isLoggedIn: false } }, stale: [] },
  ])('marks every mockup stale when the Figma account changes: $change', ({ accounts: changed, stale }) => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    queryClient.setQueryData(accountsQuery(devaim).queryKey, changed);
    disconnect();

    expect(keys.listStale()).toEqual(stale);
  });

  it('marks every mockup stale when another Figma account connects', () => {
    const connected = { ...accounts, figma: { isConnected: true, name: 'Ada' } };
    const { devaim, queryClient, keys, disconnect } = setUpWatcher(projects, {}, { accounts: connected });

    queryClient.setQueryData(accountsQuery(devaim).queryKey, { ...connected, figma: { isConnected: true, name: 'Grace' } });
    disconnect();

    expect(keys.listStale()).toEqual(['mockupsFile', 'mockupsFrame']);
  });

  it('marks nothing once it is disconnected', () => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    disconnect();
    queryClient.setQueryData(projectsQuery(devaim).queryKey, [{ ...first, worktreePath: '/worktrees/moved' }, second]);
    queryClient.setQueryData(devaimFileQuery(devaim, 'project-1', 'issue.md').queryKey, '# Rewritten');
    queryClient.setQueryData(confluenceTreeQuery(devaim, 'project-1').queryKey, null);
    writeSettings(queryClient, { ...settings, savedSecrets: { ...settings.savedSecrets, figmaToken: true } });
    queryClient.setQueryData(accountsQuery(devaim).queryKey, { ...accounts, figma: { isConnected: true, name: 'Ada' } });

    expect(keys.listStale()).toEqual([]);
  });
});
