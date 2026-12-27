import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type WorkEvent, createWorkFollower } from './opencode-work.ts';

const STARTED = 'session.execution.started';
const SUCCEEDED = 'session.execution.succeeded';

describe('createWorkFollower', () => {
  itParam(
    'tells once that the agent works, then that it stopped with ${value}',
    [SUCCEEDED, 'session.execution.failed', 'session.execution.interrupted', 'session.deleted'] satisfies WorkEvent['type'][],
    (end) => {
      const follow = createWorkFollower();

      const changes = [buildEvent(STARTED), buildEvent(end), buildEvent(end)].map(follow);

      assert.deepEqual(changes, [{ kind: 'work-changed', isWorking: true }, { kind: 'work-changed', isWorking: false }, null]);
    },
  );

  it('works until the last of its sub-agents stops', () => {
    const follow = createWorkFollower();

    const changes = [
      buildEvent(STARTED, 'ses_agent'),
      buildEvent(STARTED, 'ses_first'),
      buildEvent(STARTED, 'ses_second'),
      buildEvent(SUCCEEDED, 'ses_agent'),
      buildEvent(SUCCEEDED, 'ses_second'),
      buildEvent(SUCCEEDED, 'ses_first'),
    ].map(follow);

    assert.deepEqual(changes, [
      { kind: 'work-changed', isWorking: true },
      ...[null, null, null, null],
      { kind: 'work-changed', isWorking: false },
    ]);
  });
});

function buildEvent(type: WorkEvent['type'], sessionID = 'ses_agent'): WorkEvent {
  return { type, data: { sessionID } };
}
