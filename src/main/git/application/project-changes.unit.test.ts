import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BranchChanges, DiffScope } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { itParam } from '#test-support/it-param.ts';
import { fetchProjectChanges, fetchProjectDiff } from './project-changes.ts';

const SHOP = generateRepository({ id: 'shop', baseBranch: 'dev' });
const API = generateRepository({ id: 'api', baseBranch: 'main' });
const PROJECT = generateProject({
  repositoryId: SHOP.id,
  worktreePath: '/worktrees/shop',
  branches: [
    { branch: 'dev-1-side', worktreePath: '/worktrees/side', repositoryId: SHOP.id, isAgentActive: false },
    { branch: 'main-1-api', worktreePath: '/worktrees/api', repositoryId: API.id, isAgentActive: false },
  ],
});
const FILE = generateChangedFile();
const COMMIT: DiffScope = { kind: 'commit', hash: 'a'.repeat(40) };

function setUpChanges({ isWorktreeGone = false } = {}) {
  const calls: unknown[][] = [];
  const dependencies = {
    settings: { fetch: () => generateSettings({ repositories: [SHOP, API], defaultRepositoryId: SHOP.id }) },
    system: { fileExists: () => !isWorktreeGone },
    gitChanges: {
      fetchChanges: (...parameters: unknown[]) => {
        calls.push(parameters);
        return Promise.resolve({ baseBranch: '', uncommitted: [], committed: null } satisfies BranchChanges);
      },
      fetchDiff: (...parameters: unknown[]) => {
        calls.push(parameters);
        return Promise.resolve('');
      },
    },
  };
  return { dependencies, calls };
}

describe('the changes of a project', () => {
  itParam(
    'are read in ${value.where}, against the base branch of its repository',
    [
      { where: 'its own worktree', worktreePath: undefined, expected: ['/worktrees/shop', 'dev'] },
      { where: 'the worktree of a branch it tracks', worktreePath: '/worktrees/side/', expected: ['/worktrees/side', 'dev'] },
      { where: 'a worktree of another repository', worktreePath: '/worktrees/api', expected: ['/worktrees/api', 'main'] },
    ],
    async ({ worktreePath, expected: [folder, baseBranch] }) => {
      const { dependencies, calls } = setUpChanges();

      await fetchProjectChanges(dependencies, PROJECT, worktreePath);
      await fetchProjectDiff(dependencies, PROJECT, { file: FILE, scope: COMMIT, worktreePath });

      assert.deepEqual(calls, [
        [folder, baseBranch],
        [folder, FILE, COMMIT, baseBranch],
      ]);
    },
  );

  it('are never read in a folder that does not belong to the project, nor in a worktree that is gone', async () => {
    const { dependencies, calls } = setUpChanges();
    const gone = setUpChanges({ isWorktreeGone: true });

    await assert.rejects(fetchProjectChanges(dependencies, PROJECT, '/etc'), /does not belong to this project/);
    await assert.rejects(fetchProjectDiff(dependencies, PROJECT, { file: FILE, scope: COMMIT, worktreePath: '/etc' }), /does not belong/);
    await assert.rejects(
      fetchProjectChanges(gone.dependencies, PROJECT),
      new UserFacingError('errors.projects.worktreeGone', { folder: '/worktrees/shop' }),
    );

    assert.deepEqual([...calls, ...gone.calls], []);
  });
});
