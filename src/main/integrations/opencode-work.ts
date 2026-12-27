import type { OpenCodeEvent } from '@opencode/client';
import type { ConversationChange } from '#shared/contract';

// The events of OpenCode that tell when a session starts to work, and when it stops.
export const WORK_EVENT_TYPES = [
  'session.execution.started',
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
  // A session deleted while it works sends no other end.
  'session.deleted',
] as const satisfies ReadonlyArray<OpenCodeEvent['type']>;

export interface WorkEvent {
  type: (typeof WORK_EVENT_TYPES)[number];
  data: { sessionID: string };
}

// Tells when an agent starts to work, and when it stops. Its sub-agents have sessions of their own, which work on while the
// session of the agent waits for them: the agent works as long as one session does.
export function createWorkFollower(): (event: WorkEvent) => ConversationChange | null {
  const workingSessions = new Set<string>();
  return ({ type, data: { sessionID } }) => {
    const wasWorking = workingSessions.size > 0;
    if (type === 'session.execution.started') workingSessions.add(sessionID);
    else workingSessions.delete(sessionID);
    const isWorking = workingSessions.size > 0;
    return isWorking === wasWorking ? null : { kind: 'work-changed', isWorking };
  };
}
