import { describe, expect, it } from 'vitest';
import { sessionHistoryQuery } from '#renderer/agents/index.ts';
import type { Conversation, ConversationChange, InvokeApi, NumberedChange, OpenedConversation } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateConversation, generatePermissionRequest, generateUserMessage } from '#test-support/generators/conversation.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useConversation } from './use-conversation.ts';

const PROJECT_ID = 'project-1';
const [FIRST, SECOND, THIRD] = [generateUserMessage(), generateUserMessage(), generateUserMessage()];

describe('useConversation()', () => {
  it('gives the conversation once the agent has started, then follows each change', async () => {
    const { opened, state, answer, tell } = await setUp();
    const opening = opened.open();
    const whileStarting = state();

    answer(generateConversation({ entries: [FIRST] }), 4);
    await opening;
    tell([5, SECOND], [6, THIRD]);

    expect({ whileStarting, now: state() }).toEqual({
      whileStarting: { state: 'starting', texts: null, error: null },
      now: { state: 'running', texts: [FIRST.text, SECOND.text, THIRD.text], error: null },
    });
  });

  it('keeps the changes that come before the answer, but for those that the answer holds', async () => {
    const { opened, state, answer, tell } = await setUp();
    const opening = opened.open();

    tell([4, FIRST], [5, SECOND]);
    tell([6, THIRD]);
    answer(generateConversation({ entries: [FIRST, SECOND] }), 5);
    await opening;

    expect(state().texts).toEqual([FIRST.text, SECOND.text, THIRD.text]);
  });

  it('leaves out what it has already, and what happens in another project', async () => {
    const { opened, state, answer, tell, devaim } = await setUp();
    const opening = opened.open();
    answer(generateConversation(), 1);
    await opening;

    tell([2, FIRST], [1, SECOND]);
    devaim.emit('conversationChanged', { projectId: 'project-2', changes: [addMessage(3, THIRD)] });
    devaim.emit('conversationEnded', { projectId: 'project-2' });

    expect(state()).toEqual({ state: 'running', texts: [FIRST.text], error: null });
  });

  it('keeps what was said once the agent has ended, which works no more and asks nothing', async () => {
    const { opened, state, answer, devaim } = await setUp();
    const opening = opened.open();
    answer(generateConversation({ entries: [FIRST], isWorking: true, requests: [generatePermissionRequest()] }), 1);
    await opening;

    devaim.emit('conversationEnded', { projectId: PROJECT_ID });

    expect({ ...state(), isWorking: opened.conversation.value?.isWorking, requests: opened.conversation.value?.requests }).toEqual({
      state: 'ended',
      texts: [FIRST.text],
      error: null,
      isWorking: false,
      requests: [],
    });
  });

  it('knows of an agent that ended before the answer to its opening', async () => {
    const { opened, state, answer, devaim } = await setUp();
    const opening = opened.open();

    devaim.emit('conversationEnded', { projectId: PROJECT_ID });
    answer(generateConversation({ entries: [FIRST] }), 1);
    await opening;

    expect(state()).toEqual({ state: 'ended', texts: [FIRST.text], error: null });
  });

  it('says why the agent could not start, and starts it at the next opening', async () => {
    let attempts = 0;
    const { opened, state } = await setUp(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error('OpenCode did not start.'))
        : Promise.resolve({ conversation: generateConversation({ entries: [FIRST] }), changeNumber: 1 });
    });

    await opened.open();
    const afterFailure = state();
    await opened.open();

    expect({ afterFailure, now: state() }).toEqual({
      afterFailure: { state: 'not-started', texts: null, error: text('errors.unexpected', { message: 'OpenCode did not start.' }) },
      now: { state: 'running', texts: [FIRST.text], error: null },
    });
  });

  it('still says why the agent could not start once the main process tells that it ended', async () => {
    const { opened, state, devaim } = await setUp(() => Promise.reject(new Error('OpenCode did not start.')));
    await opened.open();

    devaim.emit('conversationEnded', { projectId: PROJECT_ID });

    expect(state().state).toBe('not-started');
  });

  it('works no more and asks nothing once a restart failed, as the last agent has ended', async () => {
    const { opened, state, answer, devaim } = await setUp();
    devaim.restartAgent.mockRejectedValue(new Error('OpenCode did not start.'));
    const opening = opened.open();
    answer(generateConversation({ entries: [FIRST], isWorking: true, requests: [generatePermissionRequest()] }), 1);
    await opening;

    await opened.restart();

    expect({ ...state(), isWorking: opened.conversation.value?.isWorking, requests: opened.conversation.value?.requests }).toEqual({
      state: 'not-started',
      texts: [FIRST.text],
      error: text('errors.unexpected', { message: 'OpenCode did not start.' }),
      isWorking: false,
      requests: [],
    });
  });

  it('marks the history of the sessions as out of date, as a start can add one', async () => {
    const { opened, answer, app, devaim } = await setUp();
    const { queryKey } = sessionHistoryQuery(devaim);
    app.data.queryClient.setQueryData(queryKey, []);
    const opening = opened.open();

    answer(generateConversation(), 1);
    await opening;

    expect(app.data.queryClient.getQueryState(queryKey)?.isInvalidated).toBe(true);
  });

  it('asks for one start only, while the agent starts and while it runs', async () => {
    const { opened, answer, devaim } = await setUp();
    const openings = [opened.open(), opened.open()];
    answer(generateConversation(), 1);
    await Promise.all(openings);

    await opened.open();

    expect(devaim.openConversation.mock.calls).toEqual([[PROJECT_ID]]);
  });
});

function addMessage(changeNumber: number, message: typeof FIRST): NumberedChange {
  const change: ConversationChange = { kind: 'entry-added', entry: message };
  return { changeNumber, change };
}

// The conversation of a project whose start is answered when the test says so, unless it gives the answers.
async function setUp(openConversation?: InvokeApi['openConversation']) {
  const answered = Promise.withResolvers<OpenedConversation>();
  const devaim = createFakeDevaim({
    openConversation: openConversation ?? (() => answered.promise),
    restartAgent: () => answered.promise,
  });
  const app = createScreenApp({ devaim });
  const opened = await app.mountComposable(() => useConversation(PROJECT_ID));
  return {
    app,
    devaim,
    opened,
    answer: (conversation: Conversation, changeNumber: number) => {
      answered.resolve({ conversation, changeNumber });
    },
    tell: (...messages: [number, typeof FIRST][]) => {
      devaim.emit('conversationChanged', {
        projectId: PROJECT_ID,
        changes: messages.map(([number, message]) => addMessage(number, message)),
      });
    },
    state: () => ({
      state: opened.state.value,
      texts: opened.conversation.value?.entries.map((entry) => (entry.kind === 'user-message' ? entry.text : entry.kind)) ?? null,
      error: opened.error.value,
    }),
  };
}
