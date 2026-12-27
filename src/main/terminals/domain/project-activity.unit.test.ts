import assert from 'node:assert/strict';
import { describe } from 'node:test';
import type { AgentEvent } from '#main/agents/domain/agent-event.ts';
import { itParam } from '#test-support/it-param.ts';
import { type RunningAgent, describeEventTurn, describeProjectActivity, findLatestTurn } from './project-activity.ts';

const ENDED_AT = '2026-01-05T09:00:00.000Z';
const TURN_ENDED: AgentEvent = { type: 'idle', at: ENDED_AT, sessionId: 'ses_main', message: '' };
const REVIEW = 'fresh-review';
const WORKING = { isWorking: true, isWaitingForUser: false };
const WAITING = { isWorking: true, isWaitingForUser: true };
const RESTING = { isWorking: false, isWaitingForUser: false };

const buildAgent = (reviewId: string | null, state: typeof WORKING, since: string): RunningAgent => ({
  reviewId,
  ...state,
  since: `2026-01-05T${since}:00.000Z`,
});
const LAST_TURN = { endedAt: ENDED_AT, outcome: 'succeeded' } as const;
const IDLE = { kind: 'idle', lastTurn: LAST_TURN };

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
      const activity = describeProjectActivity(agents, LAST_TURN);

      assert.deepEqual(activity, expected);
    },
  );
});

describe('describeEventTurn', () => {
  itParam(
    'gives ${value.expected} after ${value.label}',
    [
      { label: 'no turn', lastEvent: null, expected: null },
      { label: 'a turn that went well', lastEvent: TURN_ENDED, expected: LAST_TURN },
      {
        label: 'a turn that failed',
        lastEvent: { ...TURN_ENDED, type: 'error' as const, message: 'Quota exceeded' },
        expected: { endedAt: ENDED_AT, outcome: 'failed' },
      },
      {
        label: 'a turn that the user stopped',
        lastEvent: { ...TURN_ENDED, type: 'stopped' as const },
        expected: { endedAt: ENDED_AT, outcome: 'stopped' },
      },
      { label: 'the turn of a sub-agent', lastEvent: { ...TURN_ENDED, sessionId: 'ses_sub' }, expected: null },
    ],
    ({ lastEvent, expected }) => {
      const turn = describeEventTurn(lastEvent, 'ses_main');

      assert.deepEqual(turn, expected);
    },
  );
});

describe('findLatestTurn', () => {
  const EARLIER_TURN = { endedAt: '2026-01-04T23:00:00.000Z', outcome: 'failed' } as const;

  itParam(
    'gives the last of ${value.label}',
    [
      { label: 'two, the first being later', one: LAST_TURN, other: EARLIER_TURN, expected: LAST_TURN },
      { label: 'two, the second being later', one: EARLIER_TURN, other: LAST_TURN, expected: LAST_TURN },
      { label: 'the first only', one: EARLIER_TURN, other: null, expected: EARLIER_TURN },
      { label: 'the second only', one: null, other: EARLIER_TURN, expected: EARLIER_TURN },
      { label: 'none', one: null, other: null, expected: null },
    ],
    ({ one, other, expected }) => {
      const turn = findLatestTurn(one, other);

      assert.deepEqual(turn, expected);
    },
  );
});
