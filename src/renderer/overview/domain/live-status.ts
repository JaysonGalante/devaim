import type { BranchPullRequest, Project, ProjectActivity } from '#shared/contract';

// A branch of a project that has a worktree here.
export interface BranchFacts {
  // Its open pull request, or else the last one. Null without one.
  readonly pullRequest: BranchPullRequest | null;
  readonly worktreePath: string | null;
  // Its own commits, without those of the branches that it is stacked on.
  readonly commitCount: number;
}

// What devaim knows of a project, from its agents, its files and GitHub. What is not read yet, or does not exist, is null.
export interface ProjectFacts {
  readonly project: Pick<Project, 'type' | 'status' | 'chosenFixId'>;
  readonly activity: ProjectActivity | null;
  // Whether the user has seen the project since the last turn of its agent ended.
  readonly isLastTurnSeen: boolean;
  // The own one of the project first. Those on the base branch of their repository are not there: what is merged there is not the
  // work of the project.
  readonly branches: readonly BranchFacts[];
  // Whether one of them has a pull request, or had one before it went on.
  readonly hasHadPullRequest: boolean;
  // What the agent of a bug says. The confidence goes from 0 to 100.
  readonly investigation: { readonly isDone: boolean; readonly confidence: number | null } | null;
  // Those that the agent of a DRI project noted, and that have no answer yet.
  readonly openQuestionCount: number;
  // The copy of the Confluence pages.
  readonly pages: { readonly haveLocalChanges: boolean } | null;
}

// Where a project stands: the one thing that matters most to the user now. The dates are ISO dates.
export type LiveStatus =
  | { readonly kind: 'setup-failed' | 'setting-up' }
  // reviewId is null for the agent of the project.
  | { readonly kind: 'waiting-for-user'; readonly since: string | null; readonly reviewId: string | null }
  | { readonly kind: 'working'; readonly since: string | null; readonly task: 'review' | 'investigation' | null }
  | { readonly kind: 'agent-failed' | 'agent-finished'; readonly endedAt: string }
  // worktreePath is the one of the branch.
  | {
      readonly kind: 'checks-failed' | 'changes-requested';
      readonly pullRequest: BranchPullRequest;
      readonly worktreePath: string | null;
    }
  | { readonly kind: 'in-review'; readonly pullRequest: BranchPullRequest }
  | { readonly kind: 'fix-to-pick'; readonly confidence: number | null }
  | { readonly kind: 'open-questions'; readonly count: number }
  // idleSince is when the last turn of the agent ended. Null when devaim knows of none.
  | { readonly kind: 'merged'; readonly pullRequest: BranchPullRequest; readonly idleSince: string | null }
  | { readonly kind: 'pages-copied'; readonly haveLocalChanges: boolean; readonly idleSince: string | null }
  | { readonly kind: 'idle'; readonly idleSince: string | null };

// The projects that need the attention of the user, those whose agent works, and the others.
export type StatusGroup = 'attention' | 'working' | 'ready';

// The group of each kind. The kinds are in the order that the lists show them in.
const GROUPS: Record<LiveStatus['kind'], StatusGroup> = {
  'setup-failed': 'attention',
  'waiting-for-user': 'attention',
  'agent-failed': 'attention',
  'checks-failed': 'attention',
  'changes-requested': 'attention',
  'fix-to-pick': 'attention',
  'open-questions': 'attention',
  'agent-finished': 'attention',
  working: 'working',
  'setting-up': 'working',
  'in-review': 'ready',
  'pages-copied': 'ready',
  idle: 'ready',
  merged: 'ready',
};
const KINDS = Object.keys(GROUPS);

export function findGroup({ kind }: LiveStatus): StatusGroup {
  return GROUPS[kind];
}

// The pull request that a status is about, if any.
export function findPullRequest(status: LiveStatus): BranchPullRequest | null {
  return 'pullRequest' in status ? status.pullRequest : null;
}

// What comes first is what the user acts on first. Two projects of the same kind keep their order.
export function sortByUrgency<Item extends { readonly status: LiveStatus }>(items: readonly Item[]): Item[] {
  return items.toSorted((one, other) => KINDS.indexOf(one.status.kind) - KINDS.indexOf(other.status.kind));
}

// An agent that waits for the user comes before all. While one works, the user has nothing to do yet, even with a failed CI: the
// agent may be fixing it. Once the work is merged, the project needs nothing more, unless its agent runs again.
export function findLiveStatus(facts: ProjectFacts): LiveStatus {
  return findRunningStatus(facts) ?? findMergedStatus(facts) ?? findPendingStatus(facts) ?? findReadyStatus(facts);
}

function findRunningStatus({ project, activity, investigation }: ProjectFacts): LiveStatus | null {
  if (activity?.kind === 'waiting-for-user') return { kind: 'waiting-for-user', since: activity.since, reviewId: activity.reviewId };
  if (project.status === 'setting-up') return { kind: 'setting-up' };
  if (activity?.kind !== 'working') return null;
  const isInvestigating = project.type === 'bug' && project.chosenFixId === null && !investigation?.isDone;
  const ownTask = isInvestigating ? 'investigation' : null;
  return { kind: 'working', since: activity.since, task: activity.reviewId === null ? ownTask : 'review' };
}

// A branch that has commits and no pull request still has work to do.
function findMergedStatus({ activity, branches }: ProjectFacts): LiveStatus | null {
  const isOver = branches.every(({ pullRequest, commitCount }) => (pullRequest ? pullRequest.state === 'merged' : commitCount === 0));
  const [merged] = listPullRequests(branches, 'merged');
  return isOver && merged ? { kind: 'merged', pullRequest: merged.pullRequest, idleSince: findIdleSince(activity) } : null;
}

// What waits for the user once no agent works, the most urgent first.
function findPendingStatus(facts: ProjectFacts): LiveStatus | null {
  const { project, activity, isLastTurnSeen, branches, hasHadPullRequest, investigation, openQuestionCount } = facts;
  if (project.status === 'setup-failed') return { kind: 'setup-failed' };
  const newTurn = activity?.kind === 'idle' && !isLastTurnSeen ? activity.lastTurn : null;
  if (newTurn?.outcome === 'failed') return { kind: 'agent-failed', endedAt: newTurn.endedAt };
  const open = listPullRequests(branches, 'open');
  const failed = open.find(({ pullRequest }) => pullRequest.checks === 'failed');
  if (failed) return { kind: 'checks-failed', ...failed };
  const refused = open.find(({ pullRequest }) => pullRequest.reviewDecision === 'CHANGES_REQUESTED');
  if (refused) return { kind: 'changes-requested', ...refused };
  // The user can also choose a fix in a message to the agent. The pull request then tells it.
  const isFixToPick = project.type === 'bug' && project.chosenFixId === null && !hasHadPullRequest && investigation?.isDone;
  if (isFixToPick) return { kind: 'fix-to-pick', confidence: investigation.confidence };
  if (openQuestionCount > 0) return { kind: 'open-questions', count: openQuestionCount };
  return newTurn?.outcome === 'succeeded' ? { kind: 'agent-finished', endedAt: newTurn.endedAt } : null;
}

function findReadyStatus({ activity, branches, pages }: ProjectFacts): LiveStatus {
  const [open] = listPullRequests(branches, 'open');
  if (open) return { kind: 'in-review', pullRequest: open.pullRequest };
  const idleSince = findIdleSince(activity);
  return pages ? { kind: 'pages-copied', haveLocalChanges: pages.haveLocalChanges, idleSince } : { kind: 'idle', idleSince };
}

function findIdleSince(activity: ProjectActivity | null): string | null {
  return activity?.kind === 'idle' ? (activity.lastTurn?.endedAt ?? null) : null;
}

function listPullRequests(
  branches: readonly BranchFacts[],
  state: BranchPullRequest['state'],
): Array<{ pullRequest: BranchPullRequest; worktreePath: string | null }> {
  return branches.flatMap(({ pullRequest, worktreePath }) => (pullRequest?.state === state ? [{ pullRequest, worktreePath }] : []));
}
