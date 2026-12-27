import { type AgentEvent, isMainAgentEvent } from '#main/agents/domain/agent-event.ts';
import { parseAgentActivity } from '#shared/agent-activity.ts';
import type { EndedTurn, ProjectActivity } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';

// An agent whose OpenCode is open now.
export interface RunningAgent {
  // The review that it runs. Null for the agent of the project.
  readonly reviewId: string | null;
  // What its activity file holds.
  readonly activityContent: string | null;
}

// What the agents of a project do, all together. One that waits for the user comes before those that work: the others go on
// without the user. An agent that does not run never works, whatever its file says.
export function describeProjectActivity(
  runningAgents: readonly RunningAgent[],
  { lastEvent, agentSessionId }: { lastEvent: AgentEvent | null; agentSessionId: string | null },
): ProjectActivity {
  const agents = runningAgents.map(({ reviewId, activityContent }) => ({ reviewId, ...parseAgentActivity(activityContent) }));
  const waiting = agents.find(({ isWaitingForUser }) => isWaitingForUser);
  if (waiting) return { kind: 'waiting-for-user', since: waiting.since, reviewId: waiting.reviewId };
  const working = agents.find(({ isWorking }) => isWorking);
  if (working) return { kind: 'working', since: working.since, reviewId: working.reviewId };
  // A sub-agent ends its turn too, and the last event can be its own.
  const isKnown = lastEvent !== null && isMainAgentEvent(lastEvent, agentSessionId);
  return { kind: 'idle', lastTurn: isKnown ? describeTurn(lastEvent) : null };
}

function describeTurn({ type, at }: AgentEvent): EndedTurn | null {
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
