import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BranchPullRequest } from '#shared/contract';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { itParam } from '#test-support/it-param.ts';
import { type BranchOnGithub, fetchPullRequests } from './fetch-pull-requests.ts';

const SHOP = generateRepository({ id: 'shop', path: '/code/shop' });
const API = generateRepository({ id: 'api', path: '/code/api' });
const PROJECT = generateProject({
  repositoryId: SHOP.id,
  branch: 'dev-1',
  worktreePath: '/worktrees/shop',
  branches: [
    { branch: 'dev-1-side', worktreePath: '/worktrees/side', repositoryId: SHOP.id, isAgentActive: false },
    { branch: 'main-1-api', worktreePath: '/worktrees/api', repositoryId: API.id, isAgentActive: false },
  ],
});
const PULL_REQUEST = generateBranchPullRequest();

function setUpGithub({
  isInstalled = true,
  repos = { [SHOP.path]: 'acme/shop', [API.path]: 'acme/api' } as Record<string, string>,
  fetchCurrentBranch = (_worktreePath: string): string | null => null,
} = {}) {
  const calls: BranchOnGithub[] = [];
  const dependencies = {
    settings: { fetch: () => generateSettings({ repositories: [SHOP, API], defaultRepositoryId: SHOP.id }) },
    git: { fetchCurrentBranch: (worktreePath: string) => Promise.resolve(fetchCurrentBranch(worktreePath)) },
    github: {
      isInstalled: () => isInstalled,
      fetchRepoName: (repoPath: string) => Promise.resolve(repos[repoPath] ?? null),
      listRemoteRepos: (repoPath: string) => Promise.resolve([repos[repoPath] ?? '', `fork-of-${repoPath}`]),
    },
    githubPullRequests: {
      listBranchPullRequests: (branch: BranchOnGithub): Promise<BranchPullRequest[]> => {
        calls.push(branch);
        return Promise.resolve([PULL_REQUEST]);
      },
    },
  };
  return { dependencies, calls };
}

describe('the pull requests of a branch', () => {
  itParam(
    'are those of ${value.where}, on its repository',
    [
      {
        where: 'the branch of the project',
        worktreePath: undefined,
        expected: { repo: 'acme/shop', headRepos: ['acme/shop', 'fork-of-/code/shop'], branch: 'dev-1' },
      },
      {
        where: 'a branch it tracks',
        worktreePath: '/worktrees/side/',
        expected: { repo: 'acme/shop', headRepos: ['acme/shop', 'fork-of-/code/shop'], branch: 'dev-1-side' },
      },
      {
        where: 'a branch of another repository',
        worktreePath: '/worktrees/api',
        expected: { repo: 'acme/api', headRepos: ['acme/api', 'fork-of-/code/api'], branch: 'main-1-api' },
      },
    ],
    async ({ worktreePath, expected }) => {
      const { dependencies, calls } = setUpGithub();

      const pullRequests = await fetchPullRequests(dependencies, PROJECT, worktreePath);

      assert.deepEqual({ pullRequests, calls }, { pullRequests: [PULL_REQUEST], calls: [expected] });
    },
  );

  itParam(
    'are those of ${value.expected} when the worktree is on ${value.current}',
    [
      { current: 'feat/renamed-by-the-agent', expected: 'feat/renamed-by-the-agent' },
      { current: null, expected: 'dev-1-side' },
    ],
    async ({ current, expected }) => {
      const { dependencies, calls } = setUpGithub({
        fetchCurrentBranch: (worktreePath) => (worktreePath === '/worktrees/side' ? current : 'another'),
      });

      await fetchPullRequests(dependencies, PROJECT, '/worktrees/side');

      assert.deepEqual(
        calls.map(({ branch }) => branch),
        [expected],
      );
    },
  );

  itParam(
    'are not looked for ${value.when}',
    [
      { when: 'when the repository is not on GitHub', setUp: { repos: {} } },
      { when: 'without the GitHub CLI', setUp: { isInstalled: false } },
    ],
    async ({ setUp }) => {
      const { dependencies, calls } = setUpGithub(setUp);

      const pullRequests = await fetchPullRequests(dependencies, PROJECT);

      assert.deepEqual({ pullRequests, calls }, { pullRequests: null, calls: [] });
    },
  );

  it('are never those of a folder that does not belong to the project', async () => {
    const { dependencies } = setUpGithub();

    await assert.rejects(fetchPullRequests(dependencies, PROJECT, '/etc'), /does not belong to this project/);
  });
});
