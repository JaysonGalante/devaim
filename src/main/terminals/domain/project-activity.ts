import type { AgentActivity } from '#shared/agent-activity.ts';
import type { EndedTurn, ProjectActivity } from '#shared/contract';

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
