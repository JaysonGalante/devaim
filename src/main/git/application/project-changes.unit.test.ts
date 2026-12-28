import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BranchChanges, DiffScope } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateDiffOfFile } from '#test-support/generators/diff-of-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateRepository, generateSettings } from '#test-support/generators/settings.ts';
import { itParam } from '#test-support/it-param.ts';
import { fetchProjectChanges, fetchProjectDiff } from './project-changes.ts';

const SHOP = generateRepository({ id: 'shop', path: '/code/shop', baseBranch: 'dev' });
const API = generateRepository({ id: 'api', path: '/code/api', baseBranch: 'main' });
const STACKED_ON = { name: 'dev-0' };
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
        return Promise.resolve(generateDiffOfFile(''));
      },
    },
  };
  return { dependencies, calls };
}

describe('the changes of a project', () => {
  itParam(
    'are read in ${value.where}, against the base branch of its repository',
    [
      { where: 'its own worktree', place: undefined, folder: '/worktrees/shop', compared: { baseBranch: 'dev', stackedOn: undefined } },
      {
        where: 'the worktree of a branch it tracks',
        place: { worktreePath: '/worktrees/side/', stackedOn: STACKED_ON },
        folder: '/worktrees/side',
        compared: { baseBranch: 'dev', stackedOn: STACKED_ON },
      },
      {
        where: 'a worktree of another repository',
        place: { worktreePath: '/worktrees/api' },
        folder: '/worktrees/api',
        compared: { baseBranch: 'main', stackedOn: undefined },
      },
      {
        where: 'the repository of a pull request outside the project',
        place: { outside: { repositoryId: API.id, branch: 'main-2', headHash: 'b'.repeat(40) }, stackedOn: STACKED_ON },
        folder: '/code/api',
        compared: { baseBranch: 'main', stackedOn: STACKED_ON, headHash: 'b'.repeat(40) },
      },
    ],
    async ({ place, folder, compared }) => {
      const { dependencies, calls } = setUpChanges();

      await fetchProjectChanges(dependencies, PROJECT, place);
      await fetchProjectDiff(dependencies, PROJECT, { file: FILE, scope: COMMIT, place });

      assert.deepEqual(calls, [
        [folder, compared],
        [folder, FILE, COMMIT, compared],
      ]);
    },
  );

  it('are never read in a folder that does not belong to the project, nor in a worktree that is gone', async () => {
    const { dependencies, calls } = setUpChanges();
    const gone = setUpChanges({ isWorktreeGone: true });

    await assert.rejects(fetchProjectChanges(dependencies, PROJECT, { worktreePath: '/etc' }), /does not belong to this project/);
    await assert.rejects(
      fetchProjectDiff(dependencies, PROJECT, { file: FILE, scope: COMMIT, place: { worktreePath: '/etc' } }),
      /does not belong/,
    );
    await assert.rejects(
      fetchProjectChanges(gone.dependencies, PROJECT),
      new UserFacingError('errors.projects.worktreeGone', { folder: '/worktrees/shop' }),
    );

    assert.deepEqual([...calls, ...gone.calls], []);
  });
});
