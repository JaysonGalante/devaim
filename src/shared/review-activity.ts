import { parseStatusFile } from './status-file.ts';

// What a file next to the report of a review holds while its session is open. devaim writes it when the review starts, then
// a plugin of devaim does, inside OpenCode.
export interface ReviewActivity {
  // Whether the agent of the review works, or one of its sub-agents.
  readonly isWorking: boolean;
  // The process of OpenCode that writes the file, once there is one.
  readonly owner?: number;
}

export function buildReviewActivityFile(reviewId: string): string {
  return `reviews/${reviewId}.activity.json`;
}

// A review works until its file says otherwise: the plugin may not have written yet, or not run at all.
export function isReviewWorking(activityContent: string | null | undefined): boolean {
  return parseStatusFile(activityContent ?? '')?.isWorking !== false;
}
