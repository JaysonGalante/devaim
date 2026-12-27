import { describe, expect, it } from 'vitest';
import type { ProjectStatus } from '#shared/contract';
import { type AgentConditions, type LastStart, type ProgramState, isAgentStartDue, isSetupFailed } from './agent-start.ts';

const STATUSES: ProjectStatus[] = ['setting-up', 'setup-failed', 'ready'];
const PROGRAM_STATES: ProgramState[] = ['not-started', 'starting', 'running', 'ended'];
const LAST_STARTS: LastStart[] = ['none', 'current', 'outdated'];
const BOOLEANS = [false, true];

// Every state that the workspace can be in.
const EVERY_STATE: AgentConditions[] = BOOLEANS.flatMap((canStart) =>
  STATUSES.flatMap((status) =>
    PROGRAM_STATES.flatMap((agent) =>
      LAST_STARTS.flatMap((lastStart) =>
        BOOLEANS.map((isModelUnavailable) => ({ canStart, status, agent, lastStart, isModelUnavailable })),
      ),
    ),
  ),
);

describe('isAgentStartDue', () => {
  it('starts the agent in three of its 144 states only', () => {
    const ready = { canStart: true, status: 'ready', agent: 'not-started' } as const;

    const due = EVERY_STATE.filter(isAgentStartDue);

    expect({ states: EVERY_STATE.length, due }).toEqual({
      states: 144,
      due: [
        // The first time, even with a model that cannot be used: the terminal then says why.
        { ...ready, lastStart: 'none', isModelUnavailable: false },
        { ...ready, lastStart: 'none', isModelUnavailable: true },
        // Once the user changed what the agent could not start with.
        { ...ready, lastStart: 'outdated', isModelUnavailable: false },
      ],
    });
  });
});

describe('isSetupFailed', () => {
  it.each<{ reason: string; setup: ProgramState; exitCode: number | null; expected: boolean }>([
    { reason: 'since devaim opened, before a retry', setup: 'not-started', exitCode: null, expected: true },
    { reason: 'again, on a retry', setup: 'ended', exitCode: 3, expected: true },
    { reason: 'to start again after a failure', setup: 'not-started', exitCode: 3, expected: true },
    { reason: 'no more while a retry starts', setup: 'starting', exitCode: 3, expected: false },
    { reason: 'no more while a retry runs', setup: 'running', exitCode: 3, expected: false },
    { reason: 'no more once a retry worked, before the project says so', setup: 'ended', exitCode: 0, expected: false },
  ])('tells that the setup failed $reason: $expected', ({ setup, exitCode, expected }) => {
    expect(isSetupFailed({ status: 'setup-failed', setup, exitCode })).toBe(expected);
  });

  it.each<ProjectStatus>(['setting-up', 'ready'])('says nothing while the project is %s', (status) => {
    const failures = PROGRAM_STATES.filter((setup) => isSetupFailed({ status, setup, exitCode: 3 }));

    expect(failures).toEqual([]);
  });
});
