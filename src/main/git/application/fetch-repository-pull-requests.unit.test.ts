import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { itParam } from '#test-support/it-param.ts';
import type { BranchesOnGithub } from './fetch-pull-requests.ts';
import { fetchRepositoryPullRequests } from './fetch-repository-pull-requests.ts';

const SHOP = generateRepository({ id: 'shop', path: '/code/shop' });
const API = generateRepository({ id: 'api', path: '/code/api' });
const PROJECTS = [
  generateProject({
    repositoryId: SHOP.id,
    branch: 'dev-1',
    worktreePath: '/worktrees/1',
    branches: [
      { branch: 'dev-1-side', worktreePath: '/worktrees/1-side', repositoryId: SHOP.id },
      { branch: 'main-1-api', worktreePath: '/worktrees/1-api', repositoryId: API.id },
    ],
  }),
  // Made before a project had a repository, so it is in the default one.
  generateProject({ branch: 'dev-2', worktreePath: '/worktrees/2' }),
  generateProject({ repositoryId: API.id, branch: 'main-3', worktreePath: '/worktrees/3' }),
  // Two projects can work on the same branch.
  generateProject({ repositoryId: SHOP.id, branch: 'dev-1', worktreePath: '/worktrees/4' }),
];
const RENAMED = 'feat/renamed-by-the-agent';
const FOUND = [generateBranchPullRequest({ headRefName: 'dev-2' })];

function setUpGithub({ isInstalled = true, repo = 'acme/shop' as string | null, renamed = {} as Record<string, string> } = {}) {
  const calls: BranchesOnGithub[] = [];
  const dependencies = {
    projects: { fetchAll: () => PROJECTS },
    settings: { fetch: () => generateSettings({ repositories: [SHOP, API], defaultRepositoryId: SHOP.id }) },
    git: { fetchCurrentBranch: (worktreePath: string) => Promise.resolve(renamed[worktreePath] ?? null) },
    github: {
      isInstalled: () => isInstalled,
      fetchRepoName: (repositoryPath: string) => Promise.resolve(repositoryPath === SHOP.path ? repo : 'acme/api'),
      listRemoteRepos: (repositoryPath: string) => Promise.resolve([`fork-of-${repositoryPath}`]),
    },
    githubPullRequests: {
      findLastPullRequests: (branches: BranchesOnGithub) => {
        calls.push(branches);
        return Promise.resolve(FOUND);
      },
    },
  };
  return { dependencies, calls };
}

describe('the pull requests of a repository', () => {
  it('are those of the branches that every project has there, once each, in one read', async () => {
    const { dependencies, calls } = setUpGithub();

    const read = await fetchRepositoryPullRequests(dependencies, SHOP.id);

    assert.deepEqual(
      { read, calls },
      {
        read: { repositoryId: SHOP.id, pullRequests: FOUND },
        calls: [{ repo: 'acme/shop', headRepos: ['fork-of-/code/shop'], branches: ['dev-1', 'dev-1-side', 'dev-2'] }],
      },
    );
  });

  it('are those of a repository other than the default one, under its own name', async () => {
    const { dependencies, calls } = setUpGithub();

    const read = await fetchRepositoryPullRequests(dependencies, API.id);

    assert.deepEqual(
      { repositoryId: read?.repositoryId, calls },
      { repositoryId: API.id, calls: [{ repo: 'acme/api', headRepos: ['fork-of-/code/api'], branches: ['main-1-api', 'main-3'] }] },
    );
  });

  it('are those of the branch that each worktree is on now, once when two went to the same one', async () => {
    const { dependencies, calls } = setUpGithub({ renamed: { '/worktrees/1-side': RENAMED, '/worktrees/2': RENAMED } });

    await fetchRepositoryPullRequests(dependencies, SHOP.id);

    assert.deepEqual(
      calls.map(({ branches }) => branches),
      [['dev-1', RENAMED]],
    );
  });

  itParam(
    'are not looked for ${value.label}',
    [
      { label: 'when the repository is not on GitHub', github: { repo: null } },
      { label: 'without the GitHub CLI', github: { isInstalled: false } },
    ],
    async ({ github }) => {
      const { dependencies, calls } = setUpGithub(github);

      const read = await fetchRepositoryPullRequests(dependencies, SHOP.id);

      assert.deepEqual({ read, calls }, { read: null, calls: [] });
    },
  );
});
