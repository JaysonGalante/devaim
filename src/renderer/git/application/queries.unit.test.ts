import { QueryClient, type QueryKey, hashKey } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { reviewsQuery } from '#renderer/agents/index.ts';
import { projectsQuery, removeTrackedBranch } from '#renderer/projects/index.ts';
import { connectSettings } from '#renderer/settings/application/queries.ts';
import { accountsQuery, settingsQuery, writeSettings } from '#renderer/settings/index.ts';
import { type ChangedFile, type ChangesPlace, type DiffScope, INVOKE_METHODS, type Project, type Settings } from '#shared/contract';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateBranchChanges } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { changeSettingsExcept, generateAccounts, generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import type { FileChoice } from '../domain/changes-views.ts';
import type { GitGateway } from './ports.ts';
import {
  branchesQuery,
  changesQuery,
  connectGit,
  diffQuery,
  gitTreeQuery,
  pullRequestsQuery,
  repositoryPullRequestsQuery,
  uncommittedCountsQuery,
} from './queries.ts';

const OWN_WORKTREE = '/worktrees/shop';
const BRANCH_WORKTREE = '/worktrees/shop-api';
const OTHER_WORKTREE = '/worktrees/other';
const file: FileChoice = { file: generateChangedFile({ path: 'src/cart.ts' }), scope: { kind: 'uncommitted' } };

function setUpGit(calls: Parameters<typeof createFakeDevaim>[0] = {}) {
  const devaim = createFakeDevaim(calls);
  return { devaim, queryClient: new QueryClient() };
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
    changesOneOwn: changesQuery(devaim, 'project-1', { worktreePath: OWN_WORKTREE }).queryKey,
    changesOneBranch: changesQuery(devaim, 'project-1', { worktreePath: BRANCH_WORKTREE }).queryKey,
    diffOne: diffQuery(devaim, 'project-1', file).queryKey,
    diffOneOwn: diffQuery(devaim, 'project-1', file, { worktreePath: OWN_WORKTREE }).queryKey,
    diffOneBranch: diffQuery(devaim, 'project-1', file, { worktreePath: BRANCH_WORKTREE }).queryKey,
    changesOneStacked: changesQuery(devaim, 'project-1', { worktreePath: BRANCH_WORKTREE, stackedOn: { name: 'dev-1' } }).queryKey,
    branchesOne: branchesQuery(devaim, 'project-1').queryKey,
    pullRequestsOne: pullRequestsQuery(devaim, 'project-1').queryKey,
    treeOne: gitTreeQuery(devaim, 'project-1').queryKey,
    changesTwo: changesQuery(devaim, 'project-2').queryKey,
    changesTwoOther: changesQuery(devaim, 'project-2', { worktreePath: OTHER_WORKTREE }).queryKey,
    diffTwo: diffQuery(devaim, 'project-2', file).queryKey,
    diffTwoOther: diffQuery(devaim, 'project-2', file, { worktreePath: OTHER_WORKTREE }).queryKey,
    branchesTwo: branchesQuery(devaim, 'project-2').queryKey,
    pullRequestsTwo: pullRequestsQuery(devaim, 'project-2').queryKey,
    treeTwo: gitTreeQuery(devaim, 'project-2').queryKey,
    repositoryOne: repositoryPullRequestsQuery(devaim, 'repository-1').queryKey,
    repositoryTwo: repositoryPullRequestsQuery(devaim, 'repository-2').queryKey,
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

const READS = [
  {
    read: 'changesQuery of the worktree of the project',
    method: 'fetchChanges',
    options: (git: GitGateway) => changesQuery(git, 'project-1'),
    args: ['project-1', undefined],
  },
  {
    read: 'changesQuery of the worktree of a branch',
    method: 'fetchChanges',
    options: (git: GitGateway) => changesQuery(git, 'project-1', { worktreePath: BRANCH_WORKTREE }),
    args: ['project-1', { worktreePath: BRANCH_WORKTREE }],
  },
  {
    read: 'diffQuery of the worktree of the project',
    method: 'fetchDiff',
    options: (git: GitGateway) => diffQuery(git, 'project-1', file),
    args: ['project-1', file.file, file.scope, undefined],
  },
  {
    read: 'diffQuery of the worktree of a branch',
    method: 'fetchDiff',
    options: (git: GitGateway) => diffQuery(git, 'project-1', file, { worktreePath: BRANCH_WORKTREE }),
    args: ['project-1', file.file, file.scope, { worktreePath: BRANCH_WORKTREE }],
  },
  {
    read: 'branchesQuery',
    method: 'fetchBranches',
    options: (git: GitGateway) => branchesQuery(git, 'project-1'),
    args: ['project-1'],
  },
  {
    read: 'uncommittedCountsQuery',
    method: 'countUncommittedFiles',
    options: (git: GitGateway) => uncommittedCountsQuery(git, 'project-1'),
    args: ['project-1'],
  },
  {
    read: 'pullRequestsQuery',
    method: 'fetchPullRequests',
    options: (git: GitGateway) => pullRequestsQuery(git, 'project-1'),
    args: ['project-1'],
  },
  {
    read: 'repositoryPullRequestsQuery',
    method: 'fetchRepositoryPullRequests',
    options: (git: GitGateway) => repositoryPullRequestsQuery(git, 'repository-1'),
    args: ['repository-1'],
  },
  {
    read: 'gitTreeQuery',
    method: 'fetchGitTree',
    options: (git: GitGateway) => gitTreeQuery(git, 'project-1'),
    args: ['project-1'],
  },
] as const;

describe('the git data of a project', () => {
  it.each(READS)('$read reads through $method, with its arguments, each time it is asked for', async ({ method, options, args }) => {
    const answer = vi.fn().mockResolvedValueOnce({ answer: 'first' }).mockResolvedValueOnce({ answer: 'second' });
    const { devaim, queryClient } = setUpGit({ [method]: answer });

    const read = [await queryClient.query(options(devaim) as never), await queryClient.query(options(devaim) as never)];

    const answers = [{ answer: 'first' }, { answer: 'second' }];
    if (method === 'fetchDiff') expect(read).toMatchObject(answers.map((diff) => ({ diff })));
    else expect(read).toEqual(answers);
    expect(answer.mock.calls).toEqual([args, args]);
  });

  it('keeps apart the pull requests of each repository', () => {
    const { devaim } = setUpGit();

    const keys = ['shop', 'api'].map((repositoryId) => hashKey(repositoryPullRequestsQuery(devaim, repositoryId).queryKey));

    expect(new Set(keys).size).toBe(2);
  });

  it('keeps apart what it reads for each project and each worktree', async () => {
    const { devaim, queryClient } = setUpGit({
      fetchChanges: (projectId, place) =>
        Promise.resolve(generateBranchChanges({ baseBranch: `${projectId} ${place?.worktreePath ?? 'own'}` })),
      fetchGitTree: (projectId) => Promise.resolve({ repo: projectId } as never),
    });
    const changes = [
      changesQuery(devaim, 'project-1'),
      changesQuery(devaim, 'project-1', { worktreePath: BRANCH_WORKTREE }),
      changesQuery(devaim, 'project-2'),
    ];
    const trees = [gitTreeQuery(devaim, 'project-1'), gitTreeQuery(devaim, 'project-2')];

    await Promise.all([...changes.map((query) => queryClient.query(query)), ...trees.map((query) => queryClient.query(query))]);

    expect({
      changes: changes.map(({ queryKey }) => queryClient.getQueryData(queryKey)?.baseBranch),
      trees: trees.map(({ queryKey }) => queryClient.getQueryData(queryKey)?.repo),
    }).toEqual({
      changes: ['project-1 own', `project-1 ${BRANCH_WORKTREE}`, 'project-2 own'],
      trees: ['project-1', 'project-2'],
    });
  });

  it('keeps apart the diffs of a file by its worktree, its change and where it was before, not by its letter or its lines', () => {
    const { devaim } = setUpGit();
    const buildKey = (choice: Partial<ChangedFile>, scope: DiffScope = { kind: 'uncommitted' }, place?: ChangesPlace) =>
      hashKey(diffQuery(devaim, 'project-1', { file: { ...file.file, ...choice }, scope }, place).queryKey);

    const others = [
      buildKey({ path: 'src/other.ts' }),
      buildKey({ isUntracked: true }),
      buildKey({ previousPath: 'src/before.ts' }),
      buildKey({}, { kind: 'committed' }),
      buildKey({}, { kind: 'commit', hash: 'a' }),
      buildKey({}, { kind: 'commit', hash: 'b' }),
      buildKey({}, { kind: 'uncommitted' }, { worktreePath: BRANCH_WORKTREE }),
      buildKey({}, { kind: 'uncommitted' }, { worktreePath: BRANCH_WORKTREE, stackedOn: { name: 'dev-1' } }),
    ];

    expect({
      isSame: buildKey({ status: 'A', lines: { added: 1, removed: 2 } }) === buildKey({}),
      others: new Set([buildKey({}), ...others]).size,
    }).toEqual({
      isSame: true,
      others: others.length + 1,
    });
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
  const BRANCH_CHANGES = ['changesOneBranch', 'changesOneStacked', 'diffOneBranch'];
  const EVERY_REPOSITORY = ['repositoryOne', 'repositoryTwo'];
  const EVERY_ON_GITHUB = ['pullRequestsOne', 'pullRequestsTwo', ...EVERY_REPOSITORY, 'treeOne', 'treeTwo'];
  // The pull requests of a repository are those of every project there.
  const EVERY_BRANCH_OF_ONE = ['branchesOne', 'pullRequestsOne', ...EVERY_REPOSITORY, 'treeOne'];
  const EVERY_GIT_KEY = [
    ...['branchesOne', 'branchesTwo'],
    ...['changesOne', 'changesOneBranch', 'changesOneOwn', 'changesOneStacked', 'changesTwo', 'changesTwoOther'],
    ...['diffOne', 'diffOneBranch', 'diffOneOwn', 'diffTwo', 'diffTwoOther'],
    ...EVERY_ON_GITHUB,
  ];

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
  ] as const)('marks all the git data stale when $field changes, with no call', ({ field, value }) => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    writeSettings(queryClient, { ...settings, [field]: value });
    disconnect();

    expect(keys.listStale()).toEqual(EVERY_GIT_KEY);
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

    expect(keys.listStale()).toEqual(EVERY_GIT_KEY);
  });

  it.each([
    {
      change: 'GitHub signed out',
      accounts: { ...accounts, github: { isInstalled: true, isLoggedIn: false } },
      stale: EVERY_ON_GITHUB,
    },
    {
      change: 'GitHub CLI removed',
      accounts: { ...accounts, github: { isInstalled: false, isLoggedIn: false } },
      stale: EVERY_ON_GITHUB,
    },
    {
      change: 'another GitHub user signed in',
      accounts: { ...accounts, github: { isInstalled: true, isLoggedIn: true, login: 'someone-else' } },
      stale: EVERY_ON_GITHUB,
    },
    { change: 'Claude Code signed out', accounts: { ...accounts, claudeCode: { isInstalled: true, isLoggedIn: false } }, stale: [] },
  ])('marks every tree and every pull request stale when the GitHub account changes: $change', ({ accounts: changed, stale }) => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher();

    queryClient.setQueryData(accountsQuery(devaim).queryKey, changed);
    disconnect();

    expect(keys.listStale()).toEqual(stale);
  });

  it.each([
    {
      change: 'worktree moved',
      after: [{ ...first, worktreePath: '/worktrees/moved' }, second],
      stale: ['changesOne', 'changesOneOwn', 'diffOne', 'diffOneOwn', ...EVERY_BRANCH_OF_ONE],
    },
    {
      change: 'branch tracked, whose folder the main process refused before',
      after: [first, { ...second, branches: [{ ...branch, worktreePath: OTHER_WORKTREE }] }],
      stale: ['branchesTwo', 'changesTwoOther', 'diffTwoOther', 'pullRequestsTwo', ...EVERY_REPOSITORY, 'treeTwo'],
    },
    { change: 'branch untracked', after: [{ ...first, branches: [] }, second], stale: [...BRANCH_CHANGES, ...EVERY_BRANCH_OF_ONE] },
    {
      change: 'agent moved to a branch',
      after: [{ ...first, branches: [{ ...branch, isAgentActive: true }] }, second],
      stale: EVERY_BRANCH_OF_ONE,
    },
    {
      change: 'tracked branch renamed in its worktree',
      after: [{ ...first, branches: [{ ...branch, branch: 'dev-42-api-v2' }] }, second],
      stale: EVERY_BRANCH_OF_ONE,
    },
    {
      change: 'tracked branch moved to another repository',
      after: [{ ...first, branches: [{ ...branch, repositoryId: 'repository-other' }] }, second],
      stale: [...BRANCH_CHANGES, ...EVERY_BRANCH_OF_ONE],
    },
    { change: 'branch renamed', after: [{ ...first, branch: 'dev-42-renamed' }, second], stale: EVERY_BRANCH_OF_ONE },
    {
      change: 'repository changed',
      after: [{ ...first, repositoryId: repository.id }, second],
      stale: ['changesOne', 'changesOneOwn', 'diffOne', 'diffOneOwn', ...EVERY_BRANCH_OF_ONE],
    },
    { change: 'issue renamed', after: [{ ...first, issue: { ...first.issue, title: 'Another title' } }, second], stale: [] },
    { change: 'status changed', after: [{ ...first, status: 'setup-failed' as const }, second], stale: [] },
    { change: 'project added', before: [first], after: [second, first], stale: EVERY_REPOSITORY },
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

    expect(keys.listStale()).toEqual([...BRANCH_CHANGES, ...EVERY_BRANCH_OF_ONE].sort());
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
