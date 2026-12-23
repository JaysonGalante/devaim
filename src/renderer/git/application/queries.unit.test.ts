import { QueryClient, type QueryKey } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { reviewsQuery } from '#renderer/agents/index.ts';
import { projectsQuery, removeTrackedBranch } from '#renderer/projects/index.ts';
import { connectSettings } from '#renderer/settings/application/queries.ts';
import { accountsQuery, settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import { type ChangedFile, INVOKE_METHODS, type Project, type Settings } from '#shared/contract';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { changeSettingsExcept, generateAccounts, generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { type GitData, changesQuery, connectGit, diffQuery, gitTreeQuery, readChanges, readDiff } from './queries.ts';

type Gateway = GitData['git'];

const OWN_WORKTREE = '/worktrees/shop';
const BRANCH_WORKTREE = '/worktrees/shop-api';
const OTHER_WORKTREE = '/worktrees/other';
const file: ChangedFile = { path: 'src/cart.ts', status: 'M', isUntracked: false };
const otherFile: ChangedFile = { path: 'src/cart.ts', status: 'A', isUntracked: true };

function setUpGit(calls: Parameters<typeof createFakeDevaim>[0] = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: GitData = { queryClient, git: devaim };
  return { devaim, queryClient, data };
}

// Fills every key of git, and keys of the other contexts, so a test sees which ones the watcher marks stale. The
// settings, the accounts and the projects hold what `sources` gives, or a marker.
function seedEveryKey(
  queryClient: QueryClient,
  devaim: FakeDevaim,
  sources: { settings?: Settings; accounts?: unknown; projects?: Project[] },
) {
  const keys: Record<string, QueryKey> = {
    changesOne: changesQuery(devaim, 'project-1').queryKey,
    changesOneOwn: changesQuery(devaim, 'project-1', OWN_WORKTREE).queryKey,
    changesOneBranch: changesQuery(devaim, 'project-1', BRANCH_WORKTREE).queryKey,
    diffOne: diffQuery(devaim, 'project-1', file).queryKey,
    diffOneOwn: diffQuery(devaim, 'project-1', file, OWN_WORKTREE).queryKey,
    diffOneBranch: diffQuery(devaim, 'project-1', file, BRANCH_WORKTREE).queryKey,
    treeOne: gitTreeQuery(devaim, 'project-1').queryKey,
    changesTwo: changesQuery(devaim, 'project-2').queryKey,
    changesTwoOther: changesQuery(devaim, 'project-2', OTHER_WORKTREE).queryKey,
    diffTwo: diffQuery(devaim, 'project-2', file).queryKey,
    diffTwoOther: diffQuery(devaim, 'project-2', file, OTHER_WORKTREE).queryKey,
    treeTwo: gitTreeQuery(devaim, 'project-2').queryKey,
    agentReviews: reviewsQuery(devaim, 'project-1').queryKey,
    settings: settingsQuery(devaim).queryKey,
    accounts: accountsQuery(devaim).queryKey,
    projects: projectsQuery(devaim).queryKey,
  };
  for (const [name, key] of Object.entries(keys)) {
    queryClient.setQueryData(key, (sources as Record<string, unknown>)[name] ?? { seeded: name });
  }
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

const READS_OF_THE_OLD_WINDOW = [
  {
    read: 'changesQuery of the worktree of the project',
    method: 'listChanges',
    options: (git: Gateway) => changesQuery(git, 'project-1'),
    run: (data: GitData) => readChanges(data, 'project-1'),
    args: ['project-1', undefined],
  },
  {
    read: 'changesQuery of the worktree of a branch',
    method: 'listChanges',
    options: (git: Gateway) => changesQuery(git, 'project-1', BRANCH_WORKTREE),
    run: (data: GitData) => readChanges(data, 'project-1', BRANCH_WORKTREE),
    args: ['project-1', BRANCH_WORKTREE],
  },
  {
    read: 'diffQuery of the worktree of the project',
    method: 'fetchDiff',
    options: (git: Gateway) => diffQuery(git, 'project-1', file),
    run: (data: GitData) => readDiff(data, 'project-1', file),
    args: ['project-1', file, undefined],
  },
  {
    read: 'diffQuery of the worktree of a branch',
    method: 'fetchDiff',
    options: (git: Gateway) => diffQuery(git, 'project-1', file, BRANCH_WORKTREE),
    run: (data: GitData) => readDiff(data, 'project-1', file, BRANCH_WORKTREE),
    args: ['project-1', file, BRANCH_WORKTREE],
  },
] as const;
const READS = [
  ...READS_OF_THE_OLD_WINDOW,
  {
    read: 'gitTreeQuery',
    method: 'fetchGitTree',
    options: (git: Gateway) => gitTreeQuery(git, 'project-1'),
    args: ['project-1'],
  },
] as const;

describe('the git data of a project', () => {
  it.each(READS)('$read reads through $method, with its arguments, each time it is asked for', async ({ method, options, args }) => {
    const answer = vi.fn().mockResolvedValueOnce({ answer: 'first' }).mockResolvedValueOnce({ answer: 'second' });
    const { devaim, queryClient } = setUpGit({ [method]: answer });

    const read = [await queryClient.query(options(devaim) as never), await queryClient.query(options(devaim) as never)];

    expect(read).toEqual([{ answer: 'first' }, { answer: 'second' }]);
    expect(answer.mock.calls).toEqual([args, args]);
  });

  it.each(READS_OF_THE_OLD_WINDOW)(
    'is read by the old window for each call, even while an earlier one is still running, and written: $read',
    async ({ method, options, run, args }) => {
      const answer = vi.fn().mockResolvedValueOnce({ answer: 'first' }).mockResolvedValueOnce({ answer: 'second' });
      const { devaim, queryClient, data } = setUpGit({ [method]: answer });

      const read = await Promise.all([run(data), run(data)]);

      expect(read).toEqual([{ answer: 'first' }, { answer: 'second' }]);
      expect(answer.mock.calls).toEqual([args, args]);
      expect(queryClient.getQueryData(options(devaim).queryKey as QueryKey)).toEqual({ answer: 'second' });
    },
  );

  it('keeps apart what it reads for each project, each worktree and each file', async () => {
    const { devaim, queryClient, data } = setUpGit({
      listChanges: (projectId, worktreePath) => Promise.resolve([{ ...file, path: `${projectId} ${worktreePath ?? 'own'}` }]),
      fetchDiff: (projectId, changed, worktreePath) => Promise.resolve(`${projectId} ${changed.status} ${worktreePath ?? 'own'}`),
      fetchGitTree: (projectId) => Promise.resolve({ repo: projectId } as never),
    });

    await Promise.all([
      readChanges(data, 'project-1'),
      readChanges(data, 'project-1', BRANCH_WORKTREE),
      readChanges(data, 'project-2'),
      readDiff(data, 'project-1', file),
      readDiff(data, 'project-1', otherFile),
      readDiff(data, 'project-1', file, BRANCH_WORKTREE),
      queryClient.query(gitTreeQuery(devaim, 'project-1')),
      queryClient.query(gitTreeQuery(devaim, 'project-2')),
    ]);

    const cached = (key: QueryKey) => queryClient.getQueryData(key);
    expect([
      cached(changesQuery(devaim, 'project-1').queryKey),
      cached(changesQuery(devaim, 'project-1', BRANCH_WORKTREE).queryKey),
      cached(changesQuery(devaim, 'project-2').queryKey),
      cached(diffQuery(devaim, 'project-1', file).queryKey),
      cached(diffQuery(devaim, 'project-1', otherFile).queryKey),
      cached(diffQuery(devaim, 'project-1', file, BRANCH_WORKTREE).queryKey),
      cached(gitTreeQuery(devaim, 'project-1').queryKey),
      cached(gitTreeQuery(devaim, 'project-2').queryKey),
    ]).toEqual([
      [{ ...file, path: 'project-1 own' }],
      [{ ...file, path: `project-1 ${BRANCH_WORKTREE}` }],
      [{ ...file, path: 'project-2 own' }],
      'project-1 M own',
      'project-1 A own',
      `project-1 M ${BRANCH_WORKTREE}`,
      { repo: 'project-1' },
      { repo: 'project-2' },
    ]);
  });
});

describe('the git data that the projects, the repositories and the GitHub account decide', () => {
  const repository = generateRepository();
  const settings = generateSettings();
  const accounts = generateAccounts();
  const branch = { branch: 'dev-42-api', worktreePath: BRANCH_WORKTREE, repositoryId: repository.id, isAgentActive: false };
  const projects = [
    generateProject({ id: 'project-1', worktreePath: OWN_WORKTREE, branches: [branch] }),
    generateProject({ id: 'project-2' }),
  ];
  const [first, second] = projects as [Project, Project];
  const BRANCH_CHANGES = ['changesOneBranch', 'diffOneBranch'];

  function setUpWatcher(before: Project[] = projects) {
    const { devaim, queryClient } = setUpGit();
    const keys = seedEveryKey(queryClient, devaim, { settings, accounts, projects: before });
    const disconnect = connectGit({ queryClient, settings: devaim, projects: devaim });
    return { devaim, queryClient, keys, disconnect };
  }

  it.each([
    { field: 'repositories', value: [...settings.repositories, repository] },
    { field: 'repositories', value: settings.repositories.map((candidate) => ({ ...candidate, baseBranch: 'develop' })) },
    { field: 'defaultRepositoryId', value: repository.id },
  ] as const)('marks every tree stale when $field changes, with no call', ({ field, value }) => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    writeSettings(queryClient, { ...settings, [field]: value });
    disconnect();

    expect(keys.listStale()).toEqual(['treeOne', 'treeTwo']);
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it('marks nothing when every other field of the settings changes', () => {
    const { queryClient, keys, disconnect } = setUpWatcher();

    writeSettings(queryClient, changeSettingsExcept(settings, ['repositories', 'defaultRepositoryId']));
    disconnect();

    expect(keys.listStale()).toEqual([]);
  });

  it('marks stale what settingsUpdated changes, as for a change of the window', () => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();
    const stopSettings = connectSettings({ queryClient, settings: devaim });

    devaim.emit('settingsUpdated', { ...settings, defaultRepositoryId: repository.id });
    stopSettings();
    disconnect();

    expect(keys.listStale()).toEqual(['treeOne', 'treeTwo']);
  });

  it.each([
    {
      change: 'GitHub signed out',
      accounts: { ...accounts, github: { isInstalled: true, isLoggedIn: false } },
      stale: ['treeOne', 'treeTwo'],
    },
    {
      change: 'GitHub CLI removed',
      accounts: { ...accounts, github: { isInstalled: false, isLoggedIn: false } },
      stale: ['treeOne', 'treeTwo'],
    },
    {
      change: 'another GitHub user signed in',
      accounts: { ...accounts, github: { isInstalled: true, isLoggedIn: true, login: 'someone-else' } },
      stale: ['treeOne', 'treeTwo'],
    },
    { change: 'Claude Code signed out', accounts: { ...accounts, claudeCode: { isInstalled: true, isLoggedIn: false } }, stale: [] },
  ])('marks every tree stale when the GitHub account changes: $change', ({ accounts: changed, stale }) => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    queryClient.setQueryData(accountsQuery(devaim).queryKey, changed);
    disconnect();

    expect(keys.listStale()).toEqual(stale);
  });

  it.each([
    {
      change: 'worktree moved',
      after: [{ ...first, worktreePath: '/worktrees/moved' }, second],
      stale: ['changesOne', 'changesOneOwn', 'diffOne', 'diffOneOwn', 'treeOne'],
    },
    {
      change: 'branch tracked, whose folder the main process refused before',
      after: [first, { ...second, branches: [{ ...branch, worktreePath: OTHER_WORKTREE }] }],
      stale: ['changesTwoOther', 'diffTwoOther', 'treeTwo'],
    },
    { change: 'branch untracked', after: [{ ...first, branches: [] }, second], stale: [...BRANCH_CHANGES, 'treeOne'] },
    {
      change: 'agent moved to a branch',
      after: [{ ...first, branches: [{ ...branch, isAgentActive: true }] }, second],
      stale: ['treeOne'],
    },
    {
      change: 'tracked branch renamed in its worktree',
      after: [{ ...first, branches: [{ ...branch, branch: 'dev-42-api-v2' }] }, second],
      stale: ['treeOne'],
    },
    {
      change: 'tracked branch moved to another repository',
      after: [{ ...first, branches: [{ ...branch, repositoryId: 'repository-other' }] }, second],
      stale: ['treeOne'],
    },
    { change: 'branch renamed', after: [{ ...first, branch: 'dev-42-renamed' }, second], stale: ['treeOne'] },
    { change: 'repository changed', after: [first, { ...second, repositoryId: repository.id }], stale: ['treeTwo'] },
    { change: 'issue renamed', after: [{ ...first, issue: { ...first.issue, title: 'Another title' } }, second], stale: [] },
    { change: 'status changed', after: [{ ...first, status: 'setup-failed' as const }, second], stale: [] },
    { change: 'project added', before: [first], after: [second, first], stale: [] },
    { change: 'project deleted', after: [second], stale: [] },
  ])('marks stale the git data of the project whose worktrees, branches or repository changed: $change', ({ before, after, stale }) => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher(before);

    queryClient.setQueryData(projectsQuery(devaim).queryKey, after);
    disconnect();

    expect(keys.listStale()).toEqual([...stale].sort());
    expect(listCalledMethods(devaim)).toEqual([]);
  });

  it('marks stale the git data of the project whose branch the window untracks', async () => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();
    devaim.removeTrackedBranch.mockResolvedValue({ ...first, branches: [] });

    await removeTrackedBranch({ queryClient, projects: devaim }, 'project-1', BRANCH_WORKTREE);
    disconnect();

    expect(keys.listStale()).toEqual([...BRANCH_CHANGES, 'treeOne']);
  });

  it('marks nothing once it is disconnected', () => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    disconnect();
    writeSettings(queryClient, { ...settings, defaultRepositoryId: repository.id });
    queryClient.setQueryData(accountsQuery(devaim).queryKey, { ...accounts, github: { isInstalled: true, isLoggedIn: false } });
    queryClient.setQueryData(projectsQuery(devaim).queryKey, [{ ...first, worktreePath: '/worktrees/moved' }, second]);

    expect(keys.listStale()).toEqual([]);
  });
});
