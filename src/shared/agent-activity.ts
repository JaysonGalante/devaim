import { parseStatusFile, toStatusDate } from './status-file.ts';

// What a file of the .devaim folder holds while the OpenCode of an agent is open: that of a project, or that of a review, whose
// file is next to its report. devaim writes it when the agent starts, then a plugin of devaim does, inside OpenCode.
export interface AgentActivity {
  // Whether the agent works, or one of its sub-agents.
  readonly isWorking: boolean;
  // Whether one of them waits for the user, who must allow a command or answer a question. Its turn goes on meanwhile, so it
  // also works.
  readonly isWaitingForUser: boolean;
  // When it began to work, to wait or to rest, as an ISO date. The work goes on from its start after an answer of the user.
  readonly since: string;
  // The process of OpenCode that writes the file, once there is one.
  readonly owner?: number;
}

// The one of the agent of a project.
export const AGENT_ACTIVITY_FILE = 'agent-activity.json';

const REVIEW_ACTIVITY_EXTENSION = '.activity.json';

export function buildReviewActivityFile(reviewId: string): string {
  return `reviews/${reviewId}${REVIEW_ACTIVITY_EXTENSION}`;
}

export function isActivityFile(fileName: string): boolean {
  return fileName === AGENT_ACTIVITY_FILE || fileName.endsWith(REVIEW_ACTIVITY_EXTENSION);
}

// An agent works until its file says otherwise: the plugin may not have written yet, or not run at all.
export function parseAgentActivity(
  content: string | null | undefined,
): Pick<AgentActivity, 'isWorking' | 'isWaitingForUser'> & { readonly since: string | null } {
  const file = parseStatusFile(content ?? '');
  return { isWorking: file?.isWorking !== false, isWaitingForUser: file?.isWaitingForUser === true, since: toStatusDate(file?.since) };
}
