import { describe, expect, it } from 'vitest';
import type { ProjectStatus } from '#shared/contract';
import { type ProgramState, isSetupFailed } from './setup-failure.ts';

const PROGRAM_STATES: ProgramState[] = ['not-started', 'starting', 'running', 'ended'];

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
