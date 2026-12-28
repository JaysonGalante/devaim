import type { ProjectStatus } from '#shared/contract';

// Where the program of a terminal stands. One that could not start is not started.
export type ProgramState = 'not-started' | 'starting' | 'running' | 'ended';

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
