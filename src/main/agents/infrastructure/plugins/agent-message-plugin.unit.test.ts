import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import {
  type AgentSessions,
  type FollowedEvent,
  NO_SESSION_ERROR,
  createFollowedUser,
  queueMessage,
  reactToEvent,
} from './agent-message-plugin.ts';

type Prompt = Parameters<AgentSessions['prompt']>[0];

const TEXT = 'Fix the count.\nThen run the tests.';

describe('reactToEvent, to what is written in a session', () => {
  it('follows the user to the session that they wrote in last', async () => {
    const { sessions } = createSessions();
    const user = createFollowedUser();

    await reactToEvent(sessions, user, generateEnqueued({ sessionID: 'ses_old' }));
    await reactToEvent(sessions, user, generateEnqueued({ sessionID: 'ses_new' }));

    assert.equal(user.sessionId, 'ses_new');
  });

  itParam(
    'stays in the session of the user when ${value.label}',
    [
      { label: 'a sub-agent works in its own', event: generateEnqueued({ sessionID: 'ses_child' }) },
      { label: 'OpenCode writes in another one', event: generateEnqueued({ sessionID: 'ses_old', type: 'synthetic' }) },
      { label: 'the other one is gone', event: generateEnqueued({ sessionID: 'ses_deleted' }) },
    ],
    async ({ event }) => {
      const { sessions } = createSessions({ parents: { ses_child: 'ses_new' }, deleted: ['ses_deleted'] });
      const user = { ...createFollowedUser(), sessionId: 'ses_new' };

      await reactToEvent(sessions, user, event);

      assert.equal(user.sessionId, 'ses_new');
    },
  );
});

describe('reactToEvent, to a stop of the agent', () => {
  it('queues the waiting message of devaim again, with its id, once', async () => {
    const { sessions, prompts } = createSessions();
    const user = await followSentMessage(sessions);

    await reactToEvent(sessions, user, generateInterrupted());
    await reactToEvent(sessions, user, generateInterrupted());

    assert.deepEqual(prompts, [{ id: 'msg_1', sessionID: 'ses_project', text: TEXT }]);
  });

  itParam(
    'leaves the agent stopped when ${value.label}',
    [
      { label: 'OpenCode stopped it', events: [generateInterrupted({ reason: 'shutdown' })] },
      { label: 'the user stopped another session', events: [generateInterrupted({ sessionID: 'ses_other' })] },
      { label: 'the message has arrived', events: [generateRemoval('session.inbox.delivered'), generateInterrupted()] },
      { label: 'the user took the message back', events: [generateRemoval('session.inbox.cancelled'), generateInterrupted()] },
    ],
    async ({ events }) => {
      const { sessions, prompts } = createSessions();
      const user = await followSentMessage(sessions);

      for (const event of events) await reactToEvent(sessions, user, event);

      assert.deepEqual(prompts, []);
    },
  );

  it('leaves the agent stopped when only a message of the user waits', async () => {
    const { sessions, prompts } = createSessions();
    const user = createFollowedUser();
    await reactToEvent(sessions, user, generateEnqueued());

    await reactToEvent(sessions, user, generateInterrupted());

    assert.deepEqual(prompts, []);
  });
});

describe('queueMessage', () => {
  itParam(
    'queues the message in ${value.label}',
    [
      { label: 'the session of the project until the user writes', lastSessionId: null, expected: 'ses_project' },
      { label: 'the session that the user wrote in last', lastSessionId: 'ses_new', expected: 'ses_new' },
      { label: 'the session of the project once the user deleted the last one', lastSessionId: 'ses_deleted', expected: 'ses_project' },
    ],
    async ({ lastSessionId, expected }) => {
      const { sessions, prompts } = createSessions({ deleted: ['ses_deleted'] });
      const user = { ...createFollowedUser(), sessionId: lastSessionId };

      const answer = await queueMessage(sessions, user, { sessionId: 'ses_project', text: TEXT });

      assert.deepEqual(
        { answer, prompts, sentIds: [...user.sentIds] },
        { answer: { error: null }, prompts: [{ sessionID: expected, text: TEXT }], sentIds: ['msg_1'] },
      );
    },
  );

  it('answers that there is no session when the user deleted them all', async () => {
    const { sessions, prompts } = createSessions({ deleted: ['ses_deleted'] });
    const user = { ...createFollowedUser(), sessionId: 'ses_deleted' };

    const answer = await queueMessage(sessions, user, { sessionId: null, text: TEXT });

    assert.deepEqual({ answer, prompts }, { answer: { error: NO_SESSION_ERROR }, prompts: [] });
  });

  itParam(
    'answers why OpenCode refuses the message, given ${value.label}',
    [
      { label: 'an error with a message', refusal: new Error('The model is gone'), expected: 'The model is gone' },
      {
        label: 'an error with a name only',
        refusal: Object.assign(new Error(''), { name: 'Session.NotFoundError' }),
        expected: 'Session.NotFoundError',
      },
      { label: 'something else than an error', refusal: 'busy', expected: 'busy' },
    ],
    async ({ refusal, expected }) => {
      const { sessions } = createSessions({ refusal });
      const user = createFollowedUser();

      const answer = await queueMessage(sessions, user, { sessionId: 'ses_project', text: TEXT });

      assert.deepEqual({ answer, sentIds: [...user.sentIds] }, { answer: { error: expected }, sentIds: [] });
    },
  );
});

// The sessions of OpenCode. Each message queued gets the id msg_1.
function createSessions({
  parents = {},
  deleted = [],
  refusal,
}: { parents?: Record<string, string>; deleted?: string[]; refusal?: unknown } = {}) {
  const prompts: Prompt[] = [];
  const sessions: AgentSessions = {
    get: async ({ sessionID }) => {
      if (deleted.includes(sessionID)) throw new Error('Session not found');
      return { parentID: parents[sessionID] };
    },
    prompt: async (prompt) => {
      if (refusal !== undefined) throw refusal;
      prompts.push(prompt);
      return { id: 'msg_1' };
    },
  };
  return { sessions, prompts };
}

// What the plugin knows once OpenCode keeps a message of devaim.
async function followSentMessage(sessions: AgentSessions) {
  const user = createFollowedUser();
  await reactToEvent(sessions, user, generateEnqueued());
  user.sentIds.add('msg_1');
  return user;
}

function generateEnqueued({
  sessionID = 'ses_project',
  type = 'user',
}: { sessionID?: string; type?: 'user' | 'synthetic' } = {}): FollowedEvent {
  const item = { type, payload: { text: TEXT }, delivery: 'steer' as const };
  return { type: 'session.inbox.enqueued', data: { sessionID, inboxID: 'msg_1', item } };
}

function generateRemoval(type: 'session.inbox.delivered' | 'session.inbox.cancelled'): FollowedEvent {
  return { type, data: { sessionID: 'ses_project', inboxID: 'msg_1' } };
}

function generateInterrupted({
  sessionID = 'ses_project',
  reason = 'user',
}: { sessionID?: string; reason?: 'user' | 'shutdown' } = {}): FollowedEvent {
  return { type: 'session.execution.interrupted', data: { sessionID, reason } };
}
