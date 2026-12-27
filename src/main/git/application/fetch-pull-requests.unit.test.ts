import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { type BranchesOnGithub, fetchPullRequests } from './fetch-pull-requests.ts';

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
const OF_SHOP = generateBranchPullRequest({ headRefName: 'dev-1' });
const OF_API = generateBranchPullRequest({ headRefName: 'main-1-api', baseRefName: 'main' });

function setUpGithub({
  isInstalled = true,
  repos = { [SHOP.path]: 'acme/shop', [API.path]: 'acme/api' } as Record<string, string>,
  fetchCurrentBranch = (_worktreePath: string): string | null => null,
  mine = [generateBranchPullRequest({ headRefName: 'elsewhere' })],
} = {}) {
  const calls: BranchesOnGithub[] = [];
  const dependencies = {
    settings: { fetch: () => generateSettings({ repositories: [SHOP, API], defaultRepositoryId: SHOP.id }) },
    git: { fetchCurrentBranch: (worktreePath: string) => Promise.resolve(fetchCurrentBranch(worktreePath)) },
    github: {
      isInstalled: () => isInstalled,
      fetchRepoName: (repoPath: string) => Promise.resolve(repos[repoPath] ?? null),
      listRemoteRepos: (repoPath: string) => Promise.resolve([repos[repoPath] ?? '', `fork-of-${repoPath}`]),
    },
    githubPullRequests: {
      findPullRequests: (branches: BranchesOnGithub) => {
        calls.push(branches);
        return Promise.resolve({ ofBranches: [branches.repo === 'acme/shop' ? OF_SHOP : OF_API], mine });
      },
    },
  };
  return { dependencies, calls };
}

describe('the pull requests of a project', () => {
  it('are those of all its branches, in one read for each of its repositories', async () => {
    const { dependencies, calls } = setUpGithub();

    const pullRequests = await fetchPullRequests(dependencies, PROJECT);

    assert.deepEqual(
      { pullRequests, calls },
      {
        pullRequests: [
          { repositoryId: SHOP.id, pullRequests: [OF_SHOP] },
          { repositoryId: API.id, pullRequests: [OF_API] },
        ],
        calls: [
          { repo: 'acme/shop', headRepos: ['acme/shop', 'fork-of-/code/shop'], branches: ['dev-1', 'dev-1-side'] },
          { repo: 'acme/api', headRepos: ['acme/api', 'fork-of-/code/api'], branches: ['main-1-api'] },
        ],
      },
    );
  });

  it('come with the open ones of the user that are stacked on them', async () => {
    const above = generateBranchPullRequest({ headRefName: 'dev-2', baseRefName: 'dev-1-side' });
    const { dependencies } = setUpGithub({ mine: [above, generateBranchPullRequest({ baseRefName: SHOP.baseBranch })] });

    const [ofShop] = await fetchPullRequests(dependencies, PROJECT);

    assert.deepEqual(ofShop?.pullRequests, [OF_SHOP, above]);
  });

  it('are those of the branch that each worktree is on, once each, or of the one that devaim knows when it is on none', async () => {
    const { dependencies, calls } = setUpGithub({
      fetchCurrentBranch: (worktreePath) => (worktreePath === '/worktrees/api' ? null : 'feat/renamed-by-the-agent'),
    });

    await fetchPullRequests(dependencies, PROJECT);

    assert.deepEqual(
      calls.map(({ branches }) => branches),
      [['feat/renamed-by-the-agent'], ['main-1-api']],
    );
  });

  it('leave out a repository that is not on GitHub', async () => {
    const { dependencies } = setUpGithub({ repos: { [API.path]: 'acme/api' } });

    const pullRequests = await fetchPullRequests(dependencies, PROJECT);

    assert.deepEqual(
      pullRequests.map(({ repositoryId }) => repositoryId),
      [API.id],
    );
  });

  it('are not looked for without the GitHub CLI', async () => {
    const { dependencies, calls } = setUpGithub({ isInstalled: false });

    const pullRequests = await fetchPullRequests(dependencies, PROJECT);

    assert.deepEqual({ pullRequests, calls }, { pullRequests: [], calls: [] });
  });
});
