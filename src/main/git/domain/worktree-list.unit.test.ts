import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseLockedWorktrees } from './worktree-list.ts';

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
