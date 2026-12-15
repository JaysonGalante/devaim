import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import {
  listAllProjectBranches,
  markActiveWorktree,
  mergeTrackedBranches,
  parseBranchesFile,
  removeBranchFromFileContent,
} from './tracked-branches.ts';

describe('tracked branches domain', () => {
  it('parses both object and array formats of .devaim/branches.json', () => {
    const fromObject = parseBranchesFile(JSON.stringify({ branches: [{ branch: 'feat-a', worktreePath: '/wt/a' }] }));
    const fromArray = parseBranchesFile(JSON.stringify([{ branch: 'feat-b', worktreePath: '/wt/b', repositoryPath: '/repo/b' }]));

    assert.deepEqual(fromObject, [{ branch: 'feat-a', worktreePath: '/wt/a' }]);
    assert.deepEqual(fromArray, [{ branch: 'feat-b', worktreePath: '/wt/b', repositoryPath: '/repo/b' }]);
    assert.deepEqual(parseBranchesFile('not json'), []);
  });

  it('merges tracked branches, deduplicating by worktreePath and skipping the primary worktree', () => {
    const merged = mergeTrackedBranches(
      [{ branch: 'feat-a', worktreePath: '/wt/a', repositoryId: 'r1', isAgentActive: true }],
      [
        { branch: 'main-primary', worktreePath: '/wt/primary', repositoryId: 'r1' },
        { branch: 'feat-a', worktreePath: '/wt/a', repositoryId: 'r1' },
        { branch: 'feat-b', worktreePath: '/wt/b', repositoryId: 'r2' },
      ],
      '/wt/primary',
    );

    assert.deepEqual(merged, [
      { branch: 'feat-a', worktreePath: '/wt/a', repositoryId: 'r1', isAgentActive: true },
      { branch: 'feat-b', worktreePath: '/wt/b', repositoryId: 'r2', isAgentActive: false },
    ]);
  });

  it('marks the active worktree when the agent moves and lists all branches with the primary first', () => {
    const settings = {
      defaultRepositoryId: 'r1',
      repositories: [
        { id: 'r1', path: '/repo/1', worktreeDir: '/wt1', baseBranch: 'dev', setupCommand: '' },
        { id: 'r2', path: '/repo/2', worktreeDir: '/wt2', baseBranch: 'main', setupCommand: '' },
      ],
    };
    const branches = markActiveWorktree([], { branch: 'feat-b', worktreePath: '/wt2/b', repositoryId: 'r2' }, '/wt1/primary');
    const project = generateProject({ branch: 'dev-primary', worktreePath: '/wt1/primary', repositoryId: 'r1', branches });

    const listed = listAllProjectBranches(project, settings);
    assert.deepEqual(
      listed.map(({ branch, repositoryId, isPrimary, isAgentActive }) => ({ branch, repositoryId, isPrimary, isAgentActive })),
      [
        { branch: 'dev-primary', repositoryId: 'r1', isPrimary: true, isAgentActive: false },
        { branch: 'feat-b', repositoryId: 'r2', isPrimary: false, isAgentActive: true },
      ],
    );
  });

  it('removes a branch entry from branches.json content', () => {
    const updated = removeBranchFromFileContent(
      JSON.stringify({
        branches: [
          { branch: 'a', worktreePath: '/wt/a' },
          { branch: 'b', worktreePath: '/wt/b' },
        ],
      }),
      '/wt/a',
    );

    assert.deepEqual(parseBranchesFile(updated), [{ branch: 'b', worktreePath: '/wt/b' }]);
  });
});
