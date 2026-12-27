import { type AgentEvent, isMainAgentEvent } from '#main/agents/domain/agent-event.ts';
import type { AgentActivity } from '#shared/agent-activity.ts';
import type { EndedTurn, ProjectActivity } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';

// An agent that runs now.
export interface RunningAgent extends Pick<AgentActivity, 'isWorking' | 'isWaitingForUser'> {
  // The review that it runs. Null for the agent of the project.
  readonly reviewId: string | null;
  readonly since: string | null;
}

// What the agents of a project do, all together. One that waits for the user comes before those that work: the others go on
// without the user. An agent that does not run never works, whatever its file says.
export function describeProjectActivity(agents: readonly RunningAgent[], lastTurn: EndedTurn | null): ProjectActivity {
  const waiting = agents.find(({ isWaitingForUser }) => isWaitingForUser);
  if (waiting) return { kind: 'waiting-for-user', since: waiting.since, reviewId: waiting.reviewId };
  const working = agents.find(({ isWorking }) => isWorking);
  if (working) return { kind: 'working', since: working.since, reviewId: working.reviewId };
  return { kind: 'idle', lastTurn };
}

// The turn of the agent of a project that ended last. One can end in a terminal, and the next one in its conversation.
export function findLatestTurn(one: EndedTurn | null, other: EndedTurn | null): EndedTurn | null {
  if (one === null || other === null) return one ?? other;
  return one.endedAt > other.endedAt ? one : other;
}

// The last turn of an agent that runs in a terminal, from the last event that its plugin wrote.
export function describeEventTurn(lastEvent: AgentEvent | null, agentSessionId: string | null): EndedTurn | null {
  // A sub-agent ends its turn too, and the last event can be its own.
  if (lastEvent === null || !isMainAgentEvent(lastEvent, agentSessionId)) return null;
  const { type, at } = lastEvent;
  switch (type) {
    case 'idle':
      return { endedAt: at, outcome: 'succeeded' };
    case 'error':
      return { endedAt: at, outcome: 'failed' };
    case 'stopped':
      return { endedAt: at, outcome: 'stopped' };
    case 'moved':
      return null;
    default:
      throw new UnreachableCaseError(type);
  }
}
