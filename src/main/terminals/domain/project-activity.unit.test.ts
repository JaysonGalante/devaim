import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type RunningAgent, describeProjectActivity } from './project-activity.ts';

const ENDED_AT = '2026-01-05T09:00:00.000Z';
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
