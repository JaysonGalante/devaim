export interface LockedWorktree {
  worktreePath: string;
  reason: string;
}

export interface ListedWorktree {
  worktreePath: string;
  lockReason: string | null;
  isPrunable: boolean;
}

const WORKTREE_PREFIX = 'worktree ';
const LOCKED_LINE = /^locked(?: (.*))?$/;
const PRUNABLE_LINE = /^prunable(?: .*)?$/;
const NOT_A_GIT_REPO_PATTERN = /not a git repository|gitfile does not point to a valid repository|not a working tree/i;

export function parseWorktreeList(porcelain: string): ListedWorktree[] {
  return porcelain.split('\n\n').flatMap((entry) => {
    const lines = entry.split('\n');
    const worktreeLine = lines.find((line) => line.startsWith(WORKTREE_PREFIX));
    if (!worktreeLine) return [];
    const lockMatch = lines.map((line) => LOCKED_LINE.exec(line)).find(Boolean);
    const isPrunable = lines.some((line) => PRUNABLE_LINE.test(line));
    return [
      {
        worktreePath: worktreeLine.slice(WORKTREE_PREFIX.length),
        lockReason: lockMatch ? (lockMatch[1] ?? '') : null,
        isPrunable,
      },
    ];
  });
}

export function parseLockedWorktrees(porcelain: string): LockedWorktree[] {
  return parseWorktreeList(porcelain).flatMap(({ worktreePath, lockReason }) =>
    lockReason !== null ? [{ worktreePath, reason: lockReason }] : [],
  );
}

export function isNotGitRepositoryError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return NOT_A_GIT_REPO_PATTERN.test(message);
}
