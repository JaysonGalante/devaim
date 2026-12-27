import assert from 'node:assert/strict';
import { describe } from 'node:test';
import type { AgentEvent } from '#main/agents/domain/agent-event.ts';
import { itParam } from '#test-support/it-param.ts';
import { type RunningAgent, describeProjectActivity } from './project-activity.ts';

const ENDED_AT = '2026-01-05T09:00:00.000Z';
const TURN_ENDED: AgentEvent = { type: 'idle', at: ENDED_AT, sessionId: 'ses_main', message: '' };
const REVIEW = 'fresh-review';
const WORKING = { isWorking: true, isWaitingForUser: false };
const WAITING = { isWorking: true, isWaitingForUser: true };
const RESTING = { isWorking: false, isWaitingForUser: false };

const buildAgent = (reviewId: string | null, state: typeof WORKING, since: string): RunningAgent => ({
  reviewId,
  activityContent: JSON.stringify({ ...state, since: `2026-01-05T${since}:00.000Z` }),
});
const IDLE = { kind: 'idle', lastTurn: { endedAt: ENDED_AT, outcome: 'succeeded' } };

describe('describeProjectActivity', () => {
  itParam(
    'gives ${value.expected} for ${value.label}',
    [
      {
        label: 'an agent that works',
        agents: [buildAgent(null, WORKING, '10:00')],
        expected: { kind: 'working', since: '2026-01-05T10:00:00.000Z', reviewId: null },
      },
      {
        label: 'a review that works while the agent of the project rests',
        agents: [buildAgent(null, RESTING, '10:00'), buildAgent(REVIEW, WORKING, '10:05')],
        expected: { kind: 'working', since: '2026-01-05T10:05:00.000Z', reviewId: REVIEW },
      },
      {
        label: 'a review that waits while the agent of the project works',
        agents: [buildAgent(null, WORKING, '10:00'), buildAgent(REVIEW, WAITING, '10:05')],
        expected: { kind: 'waiting-for-user', since: '2026-01-05T10:05:00.000Z', reviewId: REVIEW },
      },
      { label: 'an agent that rests', agents: [buildAgent(null, RESTING, '10:00')], expected: IDLE },
      { label: 'no agent that runs', agents: [], expected: IDLE },
    ],
    ({ agents, expected }) => {
      const activity = describeProjectActivity(agents, { lastEvent: TURN_ENDED, agentSessionId: 'ses_main' });

      assert.deepEqual(activity, expected);
    },
  );

  itParam(
    'gives ${value.expected} for an agent that rests, after ${value.label}',
    [
      { label: 'no turn', lastEvent: null, expected: { kind: 'idle', lastTurn: null } },
      {
        label: 'a turn that failed',
        lastEvent: { ...TURN_ENDED, type: 'error' as const, message: 'Quota exceeded' },
        expected: { kind: 'idle', lastTurn: { endedAt: ENDED_AT, outcome: 'failed' } },
      },
      {
        label: 'a turn that the user stopped',
        lastEvent: { ...TURN_ENDED, type: 'stopped' as const },
        expected: { kind: 'idle', lastTurn: { endedAt: ENDED_AT, outcome: 'stopped' } },
      },
      {
        label: 'the turn of a sub-agent',
        lastEvent: { ...TURN_ENDED, sessionId: 'ses_sub' },
        expected: { kind: 'idle', lastTurn: null },
      },
    ],
    ({ lastEvent, expected }) => {
      const activity = describeProjectActivity([], { lastEvent, agentSessionId: 'ses_main' });

      assert.deepEqual(activity, expected);
    },
  );
});
