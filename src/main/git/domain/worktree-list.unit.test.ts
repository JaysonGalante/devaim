import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isNotGitRepositoryError, parseLockedWorktrees, parseWorktreeList } from './worktree-list.ts';

describe('parseWorktreeList', () => {
  it('parses worktree paths, lock reasons and prunable flags from porcelain output', () => {
    const porcelain = [
      'worktree /code/repo\nHEAD 1111111\nbranch refs/heads/dev',
      'worktree /code/worktrees/101\nHEAD 2222222\nbranch refs/heads/dev-101\nlocked on a USB drive',
      'worktree /code/worktrees/102\nHEAD 3333333\nbranch refs/heads/dev-102\nlocked',
      'worktree /code/worktrees/103\nHEAD 4444444\nbranch refs/heads/dev-103\nprunable gitdir file points to non-existent location',
      '',
    ].join('\n\n');

    assert.deepEqual(parseWorktreeList(porcelain), [
      { worktreePath: '/code/repo', lockReason: null, isPrunable: false },
      { worktreePath: '/code/worktrees/101', lockReason: 'on a USB drive', isPrunable: false },
      { worktreePath: '/code/worktrees/102', lockReason: '', isPrunable: false },
      { worktreePath: '/code/worktrees/103', lockReason: null, isPrunable: true },
    ]);
  });
});

describe('parseLockedWorktrees', () => {
  it('lists the locked worktrees with their reason, empty when none was given', () => {
    const porcelain = [
      'worktree /code/repo\nHEAD 1111111\nbranch refs/heads/dev',
      'worktree /code/worktrees/101\nHEAD 2222222\nbranch refs/heads/dev-101\nlocked on a USB drive',
      'worktree /code/worktrees/102\nHEAD 3333333\nbranch refs/heads/dev-102\nlocked',
      '',
    ].join('\n\n');

    const lockedWorktrees = parseLockedWorktrees(porcelain);

    assert.deepEqual(lockedWorktrees, [
      { worktreePath: '/code/worktrees/101', reason: 'on a USB drive' },
      { worktreePath: '/code/worktrees/102', reason: '' },
    ]);
  });
});

describe('isNotGitRepositoryError', () => {
  it('recognises git errors indicating a folder is not a git repository or worktree', () => {
    assert.equal(isNotGitRepositoryError(new Error('fatal: not a git repository (or any of the parent directories): .git')), true);
    assert.equal(isNotGitRepositoryError(new Error('fatal: gitfile does not point to a valid repository: /tmp/wt/.git')), true);
    assert.equal(isNotGitRepositoryError(new Error("fatal: '/tmp/wt' is not a working tree")), true);
    assert.equal(isNotGitRepositoryError(new Error('fatal: cannot remove a locked working tree')), false);
  });
});
