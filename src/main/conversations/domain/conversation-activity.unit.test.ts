import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateAgentStep, generateConversation, generatePermissionRequest } from '#test-support/generators/conversation.ts';
import { itParam } from '#test-support/it-param.ts';
import { type ConversationActivity, RESTING_ACTIVITY, findEndedTurn, followActivity } from './conversation-activity.ts';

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
      { workingSince: '10:00', waitingSince: null, entryBefore: null },
      { workingSince: '10:00', waitingSince: '10:05', entryBefore: null },
      { workingSince: '10:00', waitingSince: null, entryBefore: null },
      RESTING_ACTIVITY,
    ]);
  });

  it('tells since when the agent asks, even when it asks before devaim hears that it works', () => {
    const activities = follow([
      [generateConversation({ requests: [generatePermissionRequest()] }), '10:00'],
      [WAITING, '10:01'],
    ]);

    assert.deepEqual(activities.at(-1), { workingSince: '10:01', waitingSince: '10:00', entryBefore: null });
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

describe('findEndedTurn', () => {
  itParam(
    'tells that a turn ${value.ended.turn.outcome}',
    [
      { last: generateAgentStep(), ended: { turn: { endedAt: '10:09', outcome: 'succeeded' }, reason: '' } },
      { last: { kind: 'stopped-run', id: 'run-1' } as const, ended: { turn: { endedAt: '10:09', outcome: 'stopped' }, reason: '' } },
      {
        last: { kind: 'failed-run', id: 'run-1', reason: 'Quota exceeded' } as const,
        ended: { turn: { endedAt: '10:09', outcome: 'failed' }, reason: 'Quota exceeded' },
      },
    ],
    ({ last, ended }) => {
      const before = generateAgentStep();
      const activity = followActivity(RESTING_ACTIVITY, { ...WORKING, entries: [before] }, '10:00');

      const found = findEndedTurn(activity, { ...RESTING, entries: [before, last] }, '10:09');

      assert.deepEqual(found, ended);
    },
  );

  it('tells the turn of an agent that asked something after its last entry', () => {
    const [before, step] = [generateAgentStep(), generateAgentStep()];
    const asking = follow([
      [{ ...WORKING, entries: [before] }, '10:00'],
      [{ ...WAITING, entries: [before, step] }, '10:01'],
    ]).at(-1);
    assert.ok(asking);

    const ended = findEndedTurn(asking, { ...RESTING, entries: [before, step] }, '10:09');

    assert.equal(ended?.turn.outcome, 'succeeded');
  });

  it('tells no turn while the agent works, nor for a work that brought nothing, even after an answer of the user', () => {
    const entries = [generateAgentStep()];
    const [working, answered] = follow([
      [{ ...WAITING, entries }, '10:00'],
      [{ ...WORKING, entries }, '10:01'],
    ]);
    assert.ok(working && answered);

    const found = [
      findEndedTurn(working, { ...WORKING, entries: [...entries, generateAgentStep()] }, '10:02'),
      findEndedTurn(answered, { ...RESTING, entries }, '10:02'),
      findEndedTurn(RESTING_ACTIVITY, { ...RESTING, entries }, '10:02'),
    ];

    assert.deepEqual(found, [null, null, null]);
  });
});

function follow(steps: [typeof RESTING, string][]): ConversationActivity[] {
  let activity = RESTING_ACTIVITY;
  return steps.map(([conversation, time]) => (activity = followActivity(activity, conversation, time)));
}
