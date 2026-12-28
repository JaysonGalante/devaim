import { describe, expect, it } from 'vitest';
import type { ProjectStatus } from '#shared/contract';
import { type AgentConditions, type AgentState, type LastStart, isAgentStartDue } from './agent-start.ts';

const STATUSES: ProjectStatus[] = ['setting-up', 'setup-failed', 'ready'];
const AGENT_STATES: AgentState[] = ['not-started', 'starting', 'running', 'ended'];
const LAST_STARTS: LastStart[] = ['none', 'current', 'outdated'];
const BOOLEANS = [false, true];

// Every state that a conversation can be in.
const EVERY_STATE: AgentConditions[] = BOOLEANS.flatMap((canStart) =>
  STATUSES.flatMap((status) =>
    AGENT_STATES.flatMap((agent) =>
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
        // The first time, even with a model that cannot be used: the tab then says why.
        { ...ready, lastStart: 'none', isModelUnavailable: false },
        { ...ready, lastStart: 'none', isModelUnavailable: true },
        // Once the user changed what the agent could not start with.
        { ...ready, lastStart: 'outdated', isModelUnavailable: false },
      ],
    });
  });
});
