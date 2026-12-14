export interface LockedWorktree {
  worktreePath: string;
  reason: string;
}

const WORKTREE_PREFIX = 'worktree ';
const LOCKED_LINE = /^locked(?: (.*))?$/;

export function parseLockedWorktrees(porcelain: string): LockedWorktree[] {
  return porcelain.split('\n\n').flatMap((entry) => {
    const lines = entry.split('\n');
    const worktreeLine = lines.find((line) => line.startsWith(WORKTREE_PREFIX));
    const lockMatch = lines.map((line) => LOCKED_LINE.exec(line)).find(Boolean);
    if (!worktreeLine || !lockMatch) return [];
    return [{ worktreePath: worktreeLine.slice(WORKTREE_PREFIX.length), reason: lockMatch[1] ?? '' }];
  });
}
