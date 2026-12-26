import fs from 'node:fs';
import type { OpenCodeEvent } from '@opencode/client';
import type { ReviewActivity } from '#shared/review-activity.ts';
import type { REVIEW_ACTIVITY_VARIABLE } from '../../domain/reviews.ts';

// A plugin of OpenCode that tells devaim whether a review works, in the file that devaim made for it. OpenCode ends the turn
// of an agent while its sub-agents still work, so a review works as long as any session of its OpenCode does.
// OpenCode runs a copy of this file, alone: it can only import Node modules, and types.

// Written again, as the file runs alone. Its type is that of the constant of devaim, so they cannot differ.
const FILE_VARIABLE: typeof REVIEW_ACTIVITY_VARIABLE = 'DEVAIM_REVIEW_ACTIVITY_FILE';

const FOLLOWED_TYPES = [
  'session.execution.started',
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
] as const;

type FollowedEvent = Extract<OpenCodeEvent, { type: (typeof FOLLOWED_TYPES)[number] }>;

interface ReviewContext {
  event: { subscribe(options: { types: readonly string[]; signal: AbortSignal }): AsyncIterable<FollowedEvent> };
}

interface FollowedReview {
  readonly workingSessions: Set<string>;
  // What the file says.
  isWorking: boolean;
}

export default {
  id: 'devaim.review-activity',
  setup({ event }: ReviewContext): () => void {
    const file = process.env[FILE_VARIABLE];
    if (!file || !claimFile(file)) return () => {};
    const review = shareReview(file);
    const subscription = new AbortController();
    const followSessions = async () => {
      for await (const followed of event.subscribe({ types: FOLLOWED_TYPES, signal: subscription.signal })) {
        try {
          followSession(review, followed);
          tellActivity(file, review);
        } catch {
          // The plugin goes on: the next event writes what this one could not.
        }
      }
    };
    followSessions().catch(() => {});
    return () => subscription.abort();
  },
};

// An OpenCode that the agent runs in its shell gets the same config and the same variables. The file is not for it: the
// first process that finds the file owns it, until devaim writes a new one for the next start.
function claimFile(file: string): boolean {
  try {
    const { owner } = JSON.parse(fs.readFileSync(file, 'utf8')) as ReviewActivity;
    if (owner === undefined) writeActivity(file, true);
    return owner === undefined || owner === process.pid;
  } catch {
    return false;
  }
}

// OpenCode loads a copy of this module for each folder that it opens. They all follow the same review.
function shareReview(file: string): FollowedReview {
  const shared = globalThis as unknown as Record<string, FollowedReview | undefined>;
  return (shared[`devaim.review-activity:${file}`] ??= { workingSessions: new Set(), isWorking: true });
}

function followSession({ workingSessions }: FollowedReview, { type, data }: FollowedEvent): void {
  if (type === 'session.execution.started') workingSessions.add(data.sessionID);
  else workingSessions.delete(data.sessionID);
}

function tellActivity(file: string, review: FollowedReview): void {
  const isWorking = review.workingSessions.size > 0;
  if (isWorking === review.isWorking) return;
  writeActivity(file, isWorking);
  review.isWorking = isWorking;
}

// devaim can read the file at any moment, so the file takes its name once it is whole.
function writeActivity(file: string, isWorking: boolean): void {
  const temporaryFile = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify({ isWorking, owner: process.pid } satisfies ReviewActivity));
  fs.renameSync(temporaryFile, file);
}
