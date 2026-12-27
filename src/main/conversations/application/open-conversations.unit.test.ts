import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { itParam } from '#test-support/it-param.ts';
import { createIdleAgent } from '#test-support/running-agent.ts';
import { type OpenConversation, type OpenConversations, createOpenConversations } from './open-conversations.ts';

const PROJECT_ID = 'project-1';

describe('createOpenConversations', () => {
  it('starts the next agent of a project only once the last one has ended', async () => {
    const lastEnd = Promise.withResolvers<void>();
    const conversations = createOpenConversations();
    let startCount = 0;
    const start = async () => {
      startCount += 1;
      return buildOpenConversation(startCount === 1 ? lastEnd.promise : Promise.resolve());
    };
    await conversations.open(PROJECT_ID, start);

    void conversations.close([PROJECT_ID]);
    const opening = conversations.open(PROJECT_ID, start);
    await setImmediate();
    const startsBeforeTheEnd = startCount;
    lastEnd.resolve();
    await opening;

    assert.deepEqual({ startsBeforeTheEnd, startCount }, { startsBeforeTheEnd: 1, startCount: 2 });
  });

  it('starts the next agent even when the last one failed to end', async () => {
    const conversations = createOpenConversations();
    await conversations.open(PROJECT_ID, async () => buildOpenConversation(Promise.reject(new Error('It hangs.'))));
    const closing = assert.rejects(() => conversations.close([PROJECT_ID]), { message: 'It hangs.' });
    const next = buildOpenConversation(Promise.resolve());

    const opened = await conversations.open(PROJECT_ID, async () => next);

    await closing;
    assert.equal(opened, next);
  });

  it('gives the next agent, once it has started, to what comes while devaim opens a conversation again', async () => {
    const lastEnd = Promise.withResolvers<void>();
    const conversations = createOpenConversations();
    const [last, next] = [buildOpenConversation(lastEnd.promise), buildOpenConversation(Promise.resolve())];
    await conversations.open(PROJECT_ID, async () => last);

    const reopening = conversations.reopen(PROJECT_ID, async () => next);
    const found = conversations.find(PROJECT_ID);
    lastEnd.resolve();

    assert.deepEqual([await reopening, await found], [next, next]);
  });

  it('finds no conversation once it is closed', async () => {
    const conversations = createOpenConversations();
    await conversations.open(PROJECT_ID, async () => buildOpenConversation(Promise.resolve()));

    await conversations.close([PROJECT_ID]);

    assert.equal(conversations.find(PROJECT_ID), undefined);
  });

  itParam(
    'never starts an agent that still waited when devaim ${value.title}',
    [
      { title: 'closed its conversation', close: (conversations: OpenConversations) => conversations.close([PROJECT_ID]) },
      { title: 'quit', close: (conversations: OpenConversations) => conversations.closeAll() },
    ],
    async ({ close }) => {
      const lastEnd = Promise.withResolvers<void>();
      const conversations = createOpenConversations();
      await conversations.open(PROJECT_ID, async () => buildOpenConversation(lastEnd.promise));
      void conversations.close([PROJECT_ID]);
      let hasStarted = false;
      const opening = conversations.open(PROJECT_ID, async () => {
        hasStarted = true;
        return buildOpenConversation(Promise.resolve());
      });
      const refusal = assert.rejects(opening, { message: `devaim closed the conversation of ${PROJECT_ID} before its agent started.` });

      const closing = close(conversations);
      lastEnd.resolve();
      await Promise.all([closing, refusal]);

      assert.equal(hasStarted, false);
    },
  );

  it('waits for every agent when devaim quits, even when one fails to end', async () => {
    const slowEnd = Promise.withResolvers<void>();
    const conversations = createOpenConversations();
    await conversations.open('project-failing', async () => buildOpenConversation(Promise.reject(new Error('It hangs.'))));
    await conversations.open('project-slow', async () => buildOpenConversation(slowEnd.promise));
    let isClosed = false;

    const closing = conversations.closeAll().then(() => (isClosed = true));
    await setImmediate();
    const isClosedEarly = isClosed;
    slowEnd.resolve();
    await closing;

    assert.equal(isClosedEarly, false);
  });
});

// A conversation whose agent takes as long as this to end.
function buildOpenConversation(end: Promise<void>): OpenConversation {
  // A failure is handled once devaim closes the agent.
  end.catch(() => {});
  const agent = createIdleAgent({ close: () => end });
  return { agent, read: () => agent.conversation, restartOnceIdle: () => {} };
}
