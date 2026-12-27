import type { BranchPullRequest } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { LiveStatus } from './live-status.ts';

export interface StatusLabel {
  readonly label: Text;
  readonly tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
}

// Where a project stands, in a few words. The tone never tells it alone (WCAG 1.4.1). A pull request has the words of Changes.
export function describeStatus(status: LiveStatus): StatusLabel {
  switch (status.kind) {
    case 'setup-failed':
      return { label: text('overview.status.setupFailed'), tone: 'danger' };
    case 'waiting-for-user':
      return { label: text(status.reviewId === null ? 'overview.status.waiting' : 'overview.status.reviewWaiting'), tone: 'warning' };
    case 'agent-failed':
      return { label: text('overview.status.agentFailed'), tone: 'danger' };
    case 'fix-to-pick':
      return { label: describeInvestigation(status.confidence), tone: 'warning' };
    case 'open-questions':
      return {
        label: status.count === 1 ? text('overview.status.openQuestion') : text('overview.status.openQuestions', { count: status.count }),
        tone: 'warning',
      };
    case 'agent-finished':
      return { label: text('overview.status.agentFinished'), tone: 'warning' };
    case 'working':
      return { label: describeTask(status.task), tone: 'success' };
    case 'setting-up':
      return { label: text('overview.status.settingUp'), tone: 'success' };
    case 'checks-failed':
      return { label: text('projects.changes.checksFailed'), tone: 'danger' };
    case 'changes-requested':
      return { label: text('feature.gitTree.changesRequested'), tone: 'danger' };
    case 'in-review':
      return describeReview(status.pullRequest);
    case 'merged':
      return { label: text('projects.changes.merged'), tone: 'accent' };
    case 'pages-copied':
      return { label: text(status.haveLocalChanges ? 'overview.status.localChanges' : 'overview.status.pagesSynced'), tone: 'neutral' };
    case 'idle':
      return { label: text('overview.status.idle'), tone: 'neutral' };
    default:
      throw new UnreachableCaseError(status);
  }
}

function describeInvestigation(confidence: number | null): Text {
  return confidence === null
    ? text('overview.status.investigationDone')
    : text('overview.status.investigationDoneConfidence', { confidence });
}

function describeTask(task: 'review' | 'investigation' | null): Text {
  switch (task) {
    case 'review':
      return text('overview.status.reviewing');
    case 'investigation':
      return text('overview.status.investigating');
    case null:
      return text('overview.status.working');
    default:
      throw new UnreachableCaseError(task);
  }
}

// One that waits for its checks or for a review asks for nothing.
function describeReview({ isDraft, reviewDecision }: BranchPullRequest): StatusLabel {
  if (isDraft) return { label: text('feature.gitTree.draft'), tone: 'neutral' };
  if (reviewDecision === 'APPROVED') return { label: text('feature.gitTree.approved'), tone: 'success' };
  return { label: text('overview.status.inReview'), tone: 'neutral' };
}
