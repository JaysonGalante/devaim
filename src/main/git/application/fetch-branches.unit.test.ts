import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import type { BranchHistory } from '../domain/branch-below.ts';
import { countUncommittedFiles, fetchProjectBranches } from './fetch-branches.ts';

const SHOP = generateRepository({ id: 'shop', path: '/code/shop/', baseBranch: 'dev' });
const API = generateRepository({ id: 'api', path: '/code/api', baseBranch: 'main' });
const PROJECT = generateProject({
  repositoryId: SHOP.id,
  branch: 'dev-1',
  worktreePath: '/worktrees/shop',
  branches: [
    { branch: 'dev-1-side', worktreePath: '/worktrees/side', repositoryId: SHOP.id, isAgentActive: false },
    { branch: 'main-1-api', worktreePath: '/worktrees/api', repositoryId: API.id, isAgentActive: false },
    { branch: 'dev-1-gone', worktreePath: '/worktrees/gone', repositoryId: SHOP.id, isAgentActive: false },
  ],
});
const commit = (hash: string, ...parents: string[]) => ({ hash, committedAt: `2026-01-05T10:00:0${hash}Z`, parents });
const HISTORIES: Record<string, Pick<BranchHistory, 'commits' | 'moves'>> = {
  '/worktrees/shop': { commits: [commit('2', '1'), commit('1', 'base')], moves: [{ hash: '2', reason: 'commit: 2' }] },
  '/worktrees/side': {
    commits: [commit('4', '3'), commit('3', '2', 'base'), commit('2', '1'), commit('1', 'base')],
    moves: [{ hash: '2', reason: 'branch: Created from dev-1' }],
  },
  '/worktrees/api': { commits: [], moves: [] },
};

function setUpBranches(detached?: string) {
  const asked: unknown[] = [];
  const checkedOut: Record<string, string> = {
    '/worktrees/shop': 'dev-1',
    '/worktrees/side': 'feat/renamed',
    '/worktrees/api': 'main-1-api',
  };
  const dependencies = {
    settings: { fetch: () => generateSettings({ repositories: [SHOP, API], defaultRepositoryId: SHOP.id }) },
    system: { fileExists: (filePath: string) => filePath in HISTORIES },
    git: {
      fetchCurrentBranch: (worktreePath: string) => Promise.resolve(worktreePath === detached ? null : (checkedOut[worktreePath] ?? null)),
    },
    gitBranches: {
      fetchHistory: (worktreePath: string, branch: object) => {
        asked.push({ worktreePath, ...branch });
        return Promise.resolve(HISTORIES[worktreePath] ?? assert.fail(`${worktreePath} is gone`));
      },
      countUncommittedFiles: (worktreePath: string) =>
        worktreePath in HISTORIES ? Promise.resolve(worktreePath.length) : Promise.reject(new Error('not a git repository')),
    },
  };
  return { dependencies, asked };
}

describe('the branches of a project', () => {
  it('come with their commits, without the merges, and the branch that each is stacked on', async () => {
    const { dependencies, asked } = setUpBranches();

    const branches = await fetchProjectBranches(dependencies, PROJECT);

    const ofShop = { repositoryId: SHOP.id, repositoryName: 'shop', baseBranch: 'dev', isGone: false };
    const [one, two, four] = ['1', '2', '4'].map((hash) => ({ hash, committedAt: `2026-01-05T10:00:0${hash}Z` }));
    assert.deepEqual(branches, [
      { ...ofShop, worktreePath: '/worktrees/shop', name: 'dev-1', commits: [two, one], stackedOn: null },
      { ...ofShop, worktreePath: '/worktrees/side', name: 'feat/renamed', commits: [four, two, one], stackedOn: '/worktrees/shop' },
      {
        worktreePath: '/worktrees/api',
        name: 'main-1-api',
        repositoryId: API.id,
        repositoryName: 'api',
        baseBranch: 'main',
        isGone: false,
        commits: [],
        stackedOn: null,
      },
      { ...ofShop, worktreePath: '/worktrees/gone', name: 'dev-1-gone', isGone: true, commits: [], stackedOn: null },
    ]);
    assert.deepEqual(asked, [
      { worktreePath: '/worktrees/shop', branch: 'dev-1', baseBranch: 'dev' },
      { worktreePath: '/worktrees/side', branch: 'feat/renamed', baseBranch: 'dev' },
      { worktreePath: '/worktrees/api', branch: 'main-1-api', baseBranch: 'main' },
    ]);
  });

  it('have their files not committed yet counted, but for the worktrees that git cannot read', async () => {
    const { dependencies } = setUpBranches();

    const counts = await countUncommittedFiles(dependencies, PROJECT);

    assert.deepEqual(counts, { '/worktrees/shop': 15, '/worktrees/side': 15, '/worktrees/api': 14 });
  });

  it('distinguish a detached worktree from one on its recorded branch', async () => {
    const { dependencies } = setUpBranches(PROJECT.worktreePath);

    const branches = await fetchProjectBranches(dependencies, PROJECT);

    assert.deepEqual(
      branches.map(({ name, isGone }) => ({ name, isGone })),
      [
        { name: '', isGone: false },
        { name: 'feat/renamed', isGone: false },
        { name: 'main-1-api', isGone: false },
        { name: 'dev-1-gone', isGone: true },
      ],
    );
  });
});
