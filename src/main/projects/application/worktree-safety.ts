import { type TranslatableText, text } from '#shared/i18n/text.ts';
import type { WorktreeGateway } from './ports.ts';

export type WorktreeSafetyGateway = Required<
  Pick<WorktreeGateway, 'fetchUncommittedFiles' | 'fetchWorktreeLock' | 'countUnpushedCommits' | 'fetchWorktreeBranch'>
>;

export interface WorktreeSafetyResult {
  isSafe: boolean;
  reason: TranslatableText | null;
  cause: TranslatableText | null;
}

export async function evaluateWorktreeSafety(
  worktrees: WorktreeSafetyGateway,
  { repoPath, worktreePath, branch }: { repoPath: string; worktreePath: string; branch: string },
): Promise<WorktreeSafetyResult> {
  const lock = await worktrees.fetchWorktreeLock({ repoPath, worktreePath });
  if (lock) {
    return {
      isSafe: false,
      reason: text('projects.moveProject.keptLocked'),
      cause: text('projects.branches.causeLocked'),
    };
  }
  const currentBranch = await worktrees.fetchWorktreeBranch(worktreePath);
  if (currentBranch !== null && currentBranch !== branch) {
    return {
      isSafe: false,
      reason: text('projects.moveProject.keptDifferentBranch', { branch: currentBranch }),
      cause: text('projects.branches.causeDifferentBranch', { branch: currentBranch }),
    };
  }
  const uncommitted = await worktrees.fetchUncommittedFiles(worktreePath);
  const unpushed = await worktrees.countUnpushedCommits({ repoPath, worktreePath, branch });
  if (uncommitted.length > 0 && unpushed > 0) {
    return {
      isSafe: false,
      reason: text('projects.moveProject.keptDirtyAndUnpushed', { uncommitted: uncommitted.length, commits: unpushed }),
      cause: text('projects.branches.causeDirtyAndUnpushed', { uncommitted: uncommitted.length, commits: unpushed }),
    };
  }
  if (uncommitted.length > 0) {
    return {
      isSafe: false,
      reason:
        uncommitted.length === 1
          ? text('projects.moveProject.keptUncommittedOne')
          : text('projects.moveProject.keptUncommittedMany', { count: uncommitted.length }),
      cause:
        uncommitted.length === 1
          ? text('projects.branches.causeUncommittedOne')
          : text('projects.branches.causeUncommittedMany', { count: uncommitted.length }),
    };
  }
  if (unpushed > 0) {
    return {
      isSafe: false,
      reason:
        unpushed === 1 ? text('projects.moveProject.keptUnpushedOne') : text('projects.moveProject.keptUnpushedMany', { count: unpushed }),
      cause: unpushed === 1 ? text('projects.branches.causeUnpushedOne') : text('projects.branches.causeUnpushedMany', { count: unpushed }),
    };
  }
  return { isSafe: true, reason: null, cause: null };
}
