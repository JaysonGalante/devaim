import type { BranchChanges, BranchPullRequest, CheckState, DiffScope, ProjectBranch, ProjectType, PullRequest } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { hasCommittedChanges } from './changes-views.ts';

export type StateTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

// A state of a branch or of its pull request, in words.
export interface StateLabel {
  readonly label: Text;
  readonly tone: StateTone;
}

// What the bar above the changes says of the pull request of the branch: that it is not known yet, the one it has, or that
// the agent can open one.
export type PullRequestOffer =
  | { readonly kind: 'reading' }
  | { readonly kind: 'opened'; readonly pullRequest: BranchPullRequest }
  | { readonly kind: 'missing' };

// Null when there is nothing to show, nor to open: the branch changes nothing yet, or its project is not one that ends with
// a pull request.
export function findPullRequestOffer(
  pullRequest: BranchPullRequest | null,
  changes: BranchChanges | undefined,
  projectType: ProjectType,
): PullRequestOffer | null {
  if (pullRequest) return { kind: 'opened', pullRequest };
  return projectType !== 'dri' && changes && (changes.uncommitted.length > 0 || hasCommittedChanges(changes)) ? { kind: 'missing' } : null;
}

// The open pull request of a branch, or else the last one, until the branch has commits that this one does not hold. Both the
// pull requests of the branch and its commits come with the newest first.
export function findCurrentPullRequest(
  pullRequests: readonly BranchPullRequest[],
  commits: ProjectBranch['commits'] | undefined,
): BranchPullRequest | undefined {
  const [newest] = pullRequests;
  const open = pullRequests.find(({ state }) => state === 'open');
  // Before the commits are read, nothing tells whether the branch went on.
  return open ?? (newest && commits && !hasCommitsSince(newest, commits) ? newest : undefined);
}

// Whether the branch went on after its pull request was merged or closed. When the last commit of the pull request is not
// listed, such as a merge commit that GitHub made, or one that an amend wrote again, the time tells.
function hasCommitsSince({ headHash, closedAt }: BranchPullRequest, commits: ProjectBranch['commits']): boolean {
  const headIndex = commits.findIndex(({ hash }) => hash === headHash);
  if (headIndex !== -1) return headIndex > 0;
  return closedAt !== null && commits.some(({ committedAt }) => Date.parse(committedAt) > Date.parse(closedAt));
}

// Whether the lines of a change take a new comment. The agent cannot update a pull request that is merged or closed. What is
// not committed yet is in no pull request.
export function canComment(offer: PullRequestOffer | null, scope: DiffScope): boolean {
  return offer?.kind !== 'opened' || offer.pullRequest.state === 'open' || scope.kind === 'uncommitted';
}

// The states of a pull request, in the order the card shows them. Once it is merged or closed, the others do not matter.
export function describePullRequest({ state, isDraft, checks, reviewDecision }: BranchPullRequest): StateLabel[] {
  switch (state) {
    case 'merged':
      return [{ label: text('projects.changes.merged'), tone: 'accent' }];
    case 'closed':
      return [{ label: text('projects.changes.closed'), tone: 'neutral' }];
    case 'open':
      return [isDraft ? DRAFT : null, describeChecks(checks), describeReviewDecision(reviewDecision)].filter((label) => label !== null);
    default:
      throw new UnreachableCaseError(state);
  }
}

// The one state that a list shows: what needs the user first.
export function describeMainState(pullRequest: BranchPullRequest): StateLabel | null {
  const { state, isDraft, checks, reviewDecision } = pullRequest;
  if (state !== 'open') return describePullRequest(pullRequest)[0] ?? null;
  if (checks === 'failed') return describeChecks(checks);
  if (reviewDecision === 'CHANGES_REQUESTED') return describeReviewDecision(reviewDecision);
  return isDraft ? DRAFT : (describeReviewDecision(reviewDecision) ?? describeChecks(checks));
}

export const DRAFT: StateLabel = { label: text('feature.gitTree.draft'), tone: 'neutral' };

export function describeChecks(checks: CheckState | null): StateLabel | null {
  switch (checks) {
    case 'failed':
      return { label: text('projects.changes.checksFailed'), tone: 'danger' };
    case 'running':
      return { label: text('projects.changes.checksRunning'), tone: 'neutral' };
    case 'passed':
      return { label: text('projects.changes.checksPassed'), tone: 'success' };
    case null:
      return null;
    default:
      throw new UnreachableCaseError(checks);
  }
}

export function describeReviewDecision(decision: PullRequest['reviewDecision'] | undefined): StateLabel | null {
  if (decision === 'APPROVED') return { label: text('feature.gitTree.approved'), tone: 'success' };
  if (decision === 'CHANGES_REQUESTED') return { label: text('feature.gitTree.changesRequested'), tone: 'danger' };
  if (decision === 'REVIEW_REQUIRED') return { label: text('feature.gitTree.reviewRequired'), tone: 'warning' };
  return null;
}
