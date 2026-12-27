import { UnreachableCaseError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { LiveStatus } from './live-status.ts';

// Where a project opens: a document or a terminal, and what to open there, a review by its id or a branch by its worktree.
export interface StatusPlace {
  readonly tab: 'agent' | 'setup' | 'dashboard' | 'review' | 'changes';
  readonly item: string | null;
}

export interface StatusAction {
  readonly label: Text;
  // Null to open the project as the user left it.
  readonly place: StatusPlace | null;
}

// The one thing to do next on a project, and where the user does it. Null when nothing waits for the user.
export function findAction(status: LiveStatus): StatusAction | null {
  switch (status.kind) {
    case 'setup-failed':
      return { label: text('overview.action.seeSetup'), place: { tab: 'setup', item: null } };
    case 'waiting-for-user':
      return {
        label: text('overview.action.respond'),
        place: status.reviewId === null ? { tab: 'agent', item: null } : { tab: 'review', item: status.reviewId },
      };
    case 'agent-failed':
      return { label: text('overview.action.seeError'), place: { tab: 'agent', item: null } };
    case 'checks-failed':
      return { label: text('overview.action.reviewFailure'), place: { tab: 'changes', item: status.worktreePath } };
    case 'changes-requested':
      return { label: text('overview.action.readReview'), place: { tab: 'changes', item: status.worktreePath } };
    case 'fix-to-pick':
      return { label: text('overview.action.pickFix'), place: { tab: 'dashboard', item: null } };
    case 'open-questions':
      return { label: text('overview.action.answer'), place: { tab: 'dashboard', item: null } };
    case 'agent-finished':
      return { label: text('overview.action.readAnswer'), place: { tab: 'agent', item: null } };
    case 'working':
    case 'setting-up':
      return { label: text('overview.action.open'), place: null };
    case 'in-review':
    case 'merged':
    case 'pages-copied':
    case 'idle':
      return null;
    default:
      throw new UnreachableCaseError(status);
  }
}
