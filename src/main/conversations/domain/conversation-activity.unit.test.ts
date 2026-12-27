import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateAgentStep, generateConversation, generatePermissionRequest } from '#test-support/generators/conversation.ts';
import { itParam } from '#test-support/it-param.ts';
import { type ConversationActivity, RESTING_ACTIVITY, describeEndedTurn, followActivity } from './conversation-activity.ts';

const RESTING = generateConversation();
const WORKING = generateConversation({ isWorking: true });
const WAITING = generateConversation({ isWorking: true, requests: [generatePermissionRequest()] });

describe('followActivity', () => {
  it('tells since when the agent works, and since when it waits for the user', () => {
    const activities = follow([
      [WORKING, '10:00'],
      [WAITING, '10:05'],
      [WORKING, '10:07'],
      [RESTING, '10:09'],
    ]);

    assert.deepEqual(activities, [
      { workingSince: '10:00', waitingSince: null },
      { workingSince: '10:00', waitingSince: '10:05' },
      { workingSince: '10:00', waitingSince: null },
      RESTING_ACTIVITY,
    ]);
  });

  it('tells since when the agent asks, even when it asks before devaim hears that it works', () => {
    const activities = follow([
      [generateConversation({ requests: [generatePermissionRequest()] }), '10:00'],
      [WAITING, '10:01'],
    ]);

    assert.deepEqual(activities.at(-1), { workingSince: '10:01', waitingSince: '10:00' });
  });

  itParam(
    'stays the same while the agent goes on ${value.title}',
    [
      { title: 'working', conversation: WORKING, next: generateConversation({ isWorking: true, entries: [generateAgentStep()] }) },
      {
        title: 'waiting for the user',
        conversation: WAITING,
        next: generateConversation({ isWorking: true, requests: [generatePermissionRequest(), generatePermissionRequest()] }),
      },
    ],
    ({ conversation, next }) => {
      const [first, second] = follow([
        [conversation, '10:00'],
        [next, '10:01'],
      ]);

      assert.equal(second, first);
    },
  );
});

describe('describeEndedTurn', () => {
  itParam(
    'tells that a turn ${value.outcome}',
    [
      { outcome: 'succeeded', last: generateAgentStep() },
      { outcome: 'stopped', last: { kind: 'stopped-run', id: 'run-1' } as const },
      { outcome: 'failed', last: { kind: 'failed-run', id: 'run-1', reason: 'Quota exceeded' } as const },
    ],
    ({ outcome, last }) => {
      const turn = describeEndedTurn(last, '10:09');

      assert.deepEqual(turn, { endedAt: '10:09', outcome });
    },
  );
});

function follow(steps: [typeof RESTING, string][]): ConversationActivity[] {
  let activity = RESTING_ACTIVITY;
  return steps.map(([conversation, time]) => (activity = followActivity(activity, conversation, time)));
}
