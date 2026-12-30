import { UserFacingError } from '#shared/errors.ts';
import type { BranchEntry } from '../domain/project-branches.ts';
import type { GitGateway } from './ports.ts';

const REVIEW_READ_TIMEOUT_MS = 15_000;

export async function readWithinReviewDeadline<Data>(read: Promise<Data>): Promise<Data> {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const timedOut = new Promise<never>((_, reject) => {
      deadline = setTimeout(() => {
        reject(new UserFacingError('errors.git.tooSlow', { seconds: REVIEW_READ_TIMEOUT_MS / 1000 }));
      }, REVIEW_READ_TIMEOUT_MS);
    });
    return await Promise.race([read, timedOut]);
  } finally {
    clearTimeout(deadline);
  }
}

// The picker can still have yesterday's name while Git already reads another branch in the same folder.
export async function isReviewBranchCurrent(git: GitGateway, projectId: string, { worktreePath, name }: BranchEntry): Promise<boolean> {
  if (worktreePath === null) return true;
  // An in-flight picker read may already have sampled the name before this review started.
  const branches = await readWithinReviewDeadline(git.fetchBranches(projectId));
  return branches.some((branch) => branch.worktreePath === worktreePath && branch.name === name && !branch.isGone);
}
