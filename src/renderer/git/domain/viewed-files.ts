import type { DiffOfFile, DiffScope } from '#shared/contract';
import type { FileChoice } from './changes-views.ts';
import type { BranchEntry } from './project-branches.ts';

export interface ViewedMark {
  readonly revision: string;
  readonly comparisonBase?: string;
}

// A committed patch can look different while Git and GitHub disagree about its comparison base.
export function canInvalidateViewedMark(mark: ViewedMark, scope: DiffScope, comparisonBase: string | undefined): boolean {
  return scope.kind !== 'committed' || (comparisonBase !== undefined && mark.comparisonBase === comparisonBase);
}

export function reviewBranchKey({ key, name }: Pick<BranchEntry, 'key' | 'name'>): string {
  // The key already identifies the worktree or pull request. The repository ID can arrive later than the branch.
  return JSON.stringify([key, name]);
}

// Where a pull request's marks may have been saved before it gained its worktree.
export function outsideReviewBranchKey(entry: BranchEntry | undefined): string | undefined {
  if (!entry?.worktreePath || !entry.pullRequest || entry.isGone) return undefined;
  return reviewBranchKey({ key: entry.pullRequest.url, name: entry.name });
}

export function viewedScopePrefix(branch: string, scope: DiffScope): string {
  return `${JSON.stringify([branch, scope.kind, scope.kind === 'commit' ? scope.hash : null])}\0`;
}

export function viewedFileKey(branch: string, { file, scope }: FileChoice): string {
  // The same path can have a tracked deletion, an untracked replacement, or only review comments.
  return `${viewedScopePrefix(branch, scope)}${JSON.stringify([file.path, file.previousPath ?? null, file.isUntracked, file.status === ''])}`;
}

// The final boolean in a saved file key says whether its row exists just because of review comments.
export function isGitFileKey(key: string): boolean {
  return key.endsWith(',false]');
}

// Keep a compact fingerprint of the Git preview, independent of the text read only for syntax coloring.
export async function fingerprintDiff({ hunks }: Pick<DiffOfFile, 'hunks'>): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(hunks));
  return new Uint8Array(hash).toHex();
}
