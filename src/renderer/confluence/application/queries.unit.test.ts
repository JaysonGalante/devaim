import { QueryClient, type QueryKey, useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { connectProjects } from '#renderer/projects/application/queries.ts';
import { devaimFileQuery, projectsQuery, writeDevaimFile } from '#renderer/projects/index.ts';
import { publicationQuery } from '#renderer/reviews/index.ts';
import { type ConfluenceTree, INVOKE_METHODS, type InvokeApi, type Project } from '#shared/contract';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generatePageNode } from '#test-support/generators/page-node.ts';
import { generateProject } from '#test-support/generators/project.ts';
import {
  type ConfluenceData,
  confluencePageQuery,
  confluenceTreeQuery,
  connectConfluence,
  discardConfluenceChanges,
  findConfluenceTree,
  pushConfluencePage,
  readConfluencePage,
  readConfluenceTree,
  syncConfluence,
} from './queries.ts';

type Gateway = ConfluenceData['confluence'];

const tree: ConfluenceTree = { syncedAt: '2026-12-18T10:00:00.000Z', root: generatePageNode({ id: '101' }) };

function setUpConfluence(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: ConfluenceData = { queryClient, confluence: devaim };
  return { devaim, queryClient, data };
}

// Fills every key of Confluence, the files of the .devaim folder that hold the copies, and keys of other contexts, so a
// test sees which ones a change writes and which it marks stale.
function seedEveryKey(queryClient: QueryClient, devaim: FakeDevaim, sources: { projects?: Project[] } = {}) {
  const keys: Record<string, QueryKey> = {
    treeOne: confluenceTreeQuery(devaim, 'project-1').queryKey,
    treeTwo: confluenceTreeQuery(devaim, 'project-2').queryKey,
    pageOne101: confluencePageQuery(devaim, 'project-1', '101').queryKey,
    pageOne102: confluencePageQuery(devaim, 'project-1', '102').queryKey,
    pageTwo101: confluencePageQuery(devaim, 'project-2', '101').queryKey,
    fileOne101: devaimFileQuery(devaim, 'project-1', 'confluence/pages/101.md').queryKey,
    fileOne102: devaimFileQuery(devaim, 'project-1', 'confluence/pages/102.md').queryKey,
    fileOneIssue: devaimFileQuery(devaim, 'project-1', 'issue.md').queryKey,
    fileTwo101: devaimFileQuery(devaim, 'project-2', 'confluence/pages/101.md').queryKey,
    publicationOne: publicationQuery(devaim, 'project-1').queryKey,
    projects: projectsQuery(devaim).queryKey,
  };
  const seeded: Record<string, unknown> = {
    ...Object.fromEntries(Object.keys(keys).map((name) => [name, { seeded: name }])),
    fileOne101: '# Page 101',
    ...(sources.projects && { projects: sources.projects }),
  };
  for (const [name, key] of Object.entries(keys)) queryClient.setQueryData(key, seeded[name]);
  return {
    listStale: () =>
      Object.entries(keys)
        .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
        .map(([name]) => name)
        .sort(),
    listWritten: () =>
      Object.entries(keys)
        .map(([name, key]) => [name, queryClient.getQueryData(key)])
        .filter(([name, cached]) => JSON.stringify(cached) !== JSON.stringify(seeded[name as string])),
  };
}

function listCalledMethods(devaim: FakeDevaim): string[] {
  return INVOKE_METHODS.filter((method) => devaim[method].mock.calls.length > 0);
}

// A read that answers after a timer: only a change that waits for the screen to read again sees its answer.
function answerLater(answer: unknown) {
  return () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(answer);
      }, 20);
    });
}

const READS = [
  {
    read: 'confluenceTreeQuery',
    method: 'readConfluenceTree',
    options: (confluence: Gateway) => confluenceTreeQuery(confluence, 'project-1'),
    run: (data: ConfluenceData) => readConfluenceTree(data, 'project-1'),
    args: ['project-1'],
  },
  {
    read: 'confluencePageQuery',
    method: 'readConfluencePage',
    options: (confluence: Gateway) => confluencePageQuery(confluence, 'project-1', '101'),
    run: (data: ConfluenceData) => readConfluencePage(data, 'project-1', '101'),
    args: ['project-1', '101'],
  },
] as const;

describe('the copy of the Confluence pages', () => {
  it.each(READS)('$read reads through $method, with its arguments, each time it is asked for', async ({ method, options, args }) => {
    const answer = vi.fn().mockResolvedValueOnce({ answer: 'first' }).mockResolvedValueOnce({ answer: 'second' });
    const { devaim, queryClient } = setUpConfluence({ [method]: answer });

    const read = [await queryClient.query(options(devaim) as never), await queryClient.query(options(devaim) as never)];

    expect(read).toEqual([{ answer: 'first' }, { answer: 'second' }]);
    expect(answer.mock.calls).toEqual([args, args]);
  });

  it.each(READS)(
    'is read by the old window for each call, even while an earlier one is still running, and written: $read',
    async ({ method, options, run, args }) => {
      const answer = vi.fn().mockResolvedValueOnce({ answer: 'first' }).mockResolvedValueOnce({ answer: 'second' });
      const { devaim, queryClient, data } = setUpConfluence({ [method]: answer });

      const read = await Promise.all([run(data), run(data)]);

      expect(read).toEqual([{ answer: 'first' }, { answer: 'second' }]);
      expect(answer.mock.calls).toEqual([args, args]);
      expect(queryClient.getQueryData(options(devaim).queryKey as QueryKey)).toEqual({ answer: 'second' });
    },
  );

  it('tells the project of a key of a tree, and of no other key', () => {
    const devaim = createFakeDevaim();

    const found = [
      confluenceTreeQuery(devaim, 'project-1').queryKey,
      confluencePageQuery(devaim, 'project-1', '101').queryKey,
      ['confluence', 'page', 'project-1'],
      ['confluence', 'tree'],
      ['projects', 'tree', 'project-1'],
    ].map(findConfluenceTree);

    expect(found).toEqual([{ projectId: 'project-1' }, null, null, null, null]);
  });

  it('keeps apart what it reads for each project and each page', async () => {
    const { devaim, queryClient, data } = setUpConfluence({
      readConfluenceTree: (projectId) => Promise.resolve({ ...tree, syncedAt: projectId }),
      readConfluencePage: (projectId, pageId) => Promise.resolve(`${projectId} ${pageId}`),
    });

    await Promise.all([
      readConfluenceTree(data, 'project-1'),
      readConfluenceTree(data, 'project-2'),
      readConfluencePage(data, 'project-1', '101'),
      readConfluencePage(data, 'project-1', '102'),
      readConfluencePage(data, 'project-2', '101'),
    ]);

    expect([
      queryClient.getQueryData(confluenceTreeQuery(devaim, 'project-1').queryKey)?.syncedAt,
      queryClient.getQueryData(confluenceTreeQuery(devaim, 'project-2').queryKey)?.syncedAt,
      queryClient.getQueryData(confluencePageQuery(devaim, 'project-1', '101').queryKey),
      queryClient.getQueryData(confluencePageQuery(devaim, 'project-1', '102').queryKey),
      queryClient.getQueryData(confluencePageQuery(devaim, 'project-2', '101').queryKey),
    ]).toEqual(['project-1', 'project-2', 'project-1 101', 'project-1 102', 'project-2 101']);
  });
});

const sync = (data: ConfluenceData) => syncConfluence(data, 'project-1');
const push = (data: ConfluenceData) => pushConfluencePage(data, 'project-1', '101');
const discard = (data: ConfluenceData) => discardConfluenceChanges(data, 'project-1', '101');
const EVERY_PAGE = ['fileOne101', 'fileOne102', 'pageOne101', 'pageOne102'];

const CHANGES = [
  { change: 'syncConfluence', run: sync, args: ['project-1'], answer: tree, written: [['treeOne', tree]], stale: EVERY_PAGE },
  { change: 'syncConfluence', run: sync, args: ['project-1'], answer: null, written: [['treeOne', null]], stale: EVERY_PAGE },
  { change: 'pushConfluencePage', run: push, args: ['project-1', '101'], answer: tree, written: [['treeOne', tree]], stale: [] },
  { change: 'pushConfluencePage', run: push, args: ['project-1', '101'], answer: null, written: [], stale: [] },
  {
    change: 'discardConfluenceChanges',
    run: discard,
    args: ['project-1', '101'],
    answer: tree,
    written: [['treeOne', tree]],
    stale: ['fileOne101', 'pageOne101'],
  },
  { change: 'discardConfluenceChanges', run: discard, args: ['project-1', '101'], answer: null, written: [], stale: [] },
] as const;

// What a change that fails marks stale: all it would have written or marked, whatever the main process answered.
const FAILING_CHANGES = [
  { change: 'syncConfluence', run: sync, stale: [...EVERY_PAGE, 'treeOne'] },
  { change: 'pushConfluencePage', run: push, stale: ['treeOne'] },
  { change: 'discardConfluenceChanges', run: discard, stale: ['fileOne101', 'pageOne101', 'treeOne'] },
] as const;

describe('the changes of the copy of the Confluence pages', () => {
  it.each(CHANGES)(
    '$change, answered $answer, writes the tree it returns and marks stale the copies it rewrites, with no other call',
    async ({ change, run, args, answer, written, stale }) => {
      const { devaim, queryClient, data } = setUpConfluence({ [change]: () => Promise.resolve(answer) });
      const keys = seedEveryKey(queryClient, devaim);

      const returned = await run(data);

      expect(returned).toEqual(answer);
      expect(devaim[change]).toHaveBeenCalledWith(...args);
      expect(keys.listWritten()).toEqual(written);
      expect(keys.listStale()).toEqual(stale);
      expect(listCalledMethods(devaim)).toEqual([change]);
    },
  );

  it.each(FAILING_CHANGES)(
    '$change marks stale all it would have written or marked when it fails, and fails the same way',
    async ({ change, run, stale }) => {
      const { devaim, queryClient, data } = setUpConfluence({ [change]: () => Promise.reject(new Error('Confluence refused')) });
      const keys = seedEveryKey(queryClient, devaim);

      await expect(run(data)).rejects.toThrow('Confluence refused');

      expect(keys.listWritten()).toEqual([]);
      expect(keys.listStale()).toEqual(stale);
    },
  );

  it.each([
    ...CHANGES.filter(({ stale }) => stale.length > 0).map(({ change, run, answer }) => ({
      change,
      run,
      call: () => Promise.resolve(answer),
      ends: 'ends',
    })),
    ...FAILING_CHANGES.map(({ change, run }) => ({
      change,
      run,
      call: () => Promise.reject(new Error('Confluence refused')),
      ends: 'fails',
    })),
  ])('$change has a screen showing what it marks stale read it again before it $ends', async ({ change, run, call }) => {
    const read = vi.fn().mockResolvedValueOnce('# First').mockImplementationOnce(answerLater('# Second'));
    const isPageMarked = change !== 'pushConfluencePage';
    const { devaim, queryClient, data } = setUpConfluence({
      [change]: call,
      readConfluencePage: read,
      readConfluenceTree: read,
    });
    const screen = effectScope();
    const shown = screen.run(() =>
      isPageMarked
        ? useQuery(confluencePageQuery(devaim, 'project-1', '101'), queryClient)
        : useQuery(confluenceTreeQuery(devaim, 'project-1'), queryClient),
    );
    try {
      await vi.waitUntil(() => shown?.isSuccess.value);

      await run(data).catch(() => null);

      expect(read).toHaveBeenCalledTimes(2);
      expect(shown?.data.value).toBe('# Second');
    } finally {
      screen.stop();
    }
  });
});

describe('the copy of the Confluence pages that the projects and the files of the copy decide', () => {
  const projects = [generateProject({ id: 'project-1' }), generateProject({ id: 'project-2' })];
  const [first, second] = projects as [Project, Project];

  function setUpWatcher(before: Project[] = projects) {
    const { devaim, queryClient } = setUpConfluence();
    const keys = seedEveryKey(queryClient, devaim, { projects: before });
    const stopProjects = connectProjects({ queryClient, projects: devaim });
    const stopConfluence = connectConfluence({ queryClient, projects: devaim });
    const disconnect = () => {
      stopConfluence();
      stopProjects();
    };
    return { devaim, queryClient, keys, disconnect };
  }

  it.each([
    {
      change: 'worktree moved',
      after: [{ ...first, worktreePath: '/worktrees/moved' }, second],
      stale: ['pageOne101', 'pageOne102', 'treeOne'],
    },
    { change: 'another page linked', after: [first, { ...second, confluencePageId: '202' }], stale: [] },
    { change: 'issue renamed', after: [{ ...first, issue: { ...first.issue, title: 'Another title' } }, second], stale: [] },
    { change: 'project added', before: [first], after: [second, first], stale: [] },
    { change: 'project deleted', after: [second], stale: [] },
  ])('marks stale the copy of the pages of the project whose worktree moved, with no call: $change', ({ before, after, stale }) => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher(before);

    queryClient.setQueryData(projectsQuery(devaim).queryKey, after);
    disconnect();

    expect(keys.listStale()).toEqual(stale);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it.each([
    {
      change: 'a page edited',
      file: { projectId: 'project-1', fileName: 'confluence/pages/101.md', content: '# Edited' },
      stale: ['pageOne101', 'treeOne'],
    },
    {
      change: 'a page deleted',
      file: { projectId: 'project-1', fileName: 'confluence/pages/101.md', content: null },
      stale: ['pageOne101', 'treeOne'],
    },
    {
      change: 'a page never read before',
      file: { projectId: 'project-2', fileName: 'confluence/pages/101.md', content: '# New' },
      stale: ['pageTwo101', 'treeTwo'],
    },
    {
      change: 'a page written again unchanged',
      file: { projectId: 'project-1', fileName: 'confluence/pages/101.md', content: '# Page 101' },
      stale: [],
    },
    { change: 'another file', file: { projectId: 'project-1', fileName: 'issue.md', content: '# Issue' }, stale: [] },
  ])('marks stale the tree and the page whose copy devaimFileChanged changes: $change', ({ file, stale }) => {
    const { devaim, keys, disconnect } = setUpWatcher();

    devaim.emit('devaimFileChanged', file);
    disconnect();

    expect(keys.listStale()).toEqual(stale);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it('marks stale the tree and the page whose copy the window saves', async () => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    await writeDevaimFile(
      { queryClient, projects: { ...devaim, writeDevaimFile: () => Promise.resolve() } },
      'project-1',
      'confluence/pages/102.md',
      '# Edited',
    );
    disconnect();

    expect(keys.listStale()).toEqual(['pageOne102', 'treeOne']);
  });

  it('marks nothing once it is disconnected', () => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    disconnect();
    queryClient.setQueryData(projectsQuery(devaim).queryKey, [{ ...first, worktreePath: '/worktrees/moved' }, second]);
    queryClient.setQueryData(devaimFileQuery(devaim, 'project-1', 'confluence/pages/101.md').queryKey, '# Edited');

    expect(keys.listStale()).toEqual([]);
  });
});
