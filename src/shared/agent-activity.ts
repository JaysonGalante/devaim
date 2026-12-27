import { parseStatusFile } from './status-file.ts';

// What a file of the .devaim folder holds while the OpenCode of an agent is open, such as that of a review, whose file is next
// to its report. devaim writes it when the agent starts, then a plugin of devaim does, inside OpenCode.
export interface AgentActivity {
  // Whether the agent works, or one of its sub-agents.
  readonly isWorking: boolean;
  // The process of OpenCode that writes the file, once there is one.
  readonly owner?: number;
}

export function buildReviewActivityFile(reviewId: string): string {
  return `reviews/${reviewId}.activity.json`;
}

// An agent works until its file says otherwise: the plugin may not have written yet, or not run at all.
export function isAgentWorking(activityContent: string | null | undefined): boolean {
  return parseStatusFile(activityContent ?? '')?.isWorking !== false;
}
