import type { ProjectStatus } from '#shared/contract';

// Where the program of a terminal stands. One that could not start is not started.
export type ProgramState = 'not-started' | 'starting' | 'running' | 'ended';

// The settings that the agent last started with: it never started, they are still the ones of the project, or they changed.
export type LastStart = 'none' | 'current' | 'outdated';

export interface AgentConditions {
  // False while the user does not see the project, or while it moves.
  readonly canStart: boolean;
  readonly status: ProjectStatus;
  readonly agent: ProgramState;
  readonly lastStart: LastStart;
  readonly isModelUnavailable: boolean;
}

// Whether devaim starts the agent by itself: the first time once the setup is done, then only when it could not start and
// the user changed its settings since. An agent that ended waits for the user.
export function isAgentStartDue({ canStart, status, agent, lastStart, isModelUnavailable }: AgentConditions): boolean {
  if (!canStart || status !== 'ready' || agent !== 'not-started') return false;
  return lastStart === 'none' || (lastStart === 'outdated' && !isModelUnavailable);
}

// The project keeps its failed status while its setup runs again, and for a moment once it worked.
export function isSetupFailed({
  status,
  setup,
  exitCode,
}: {
  readonly status: ProjectStatus;
  readonly setup: ProgramState;
  readonly exitCode: number | null;
}): boolean {
  if (status !== 'setup-failed') return false;
  return setup === 'not-started' || (setup === 'ended' && exitCode !== 0);
}
