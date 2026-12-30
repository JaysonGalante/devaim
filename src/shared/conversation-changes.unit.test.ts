import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  generateAgentRun,
  generateAgentStep,
  generateAgentText,
  generateAgentThought,
  generateConversation,
  generatePermissionRequest,
  generateQuestionRequest,
  generateTodoItem,
  generateToolCall,
  generateUserMessage,
  generateWorkChange,
} from '#test-support/generators/conversation.ts';
import { itParam } from '#test-support/it-param.ts';
import type { ConversationChange } from './contract/index.ts';
import { applyConversationChange, isUnstarted } from './conversation-changes.ts';

const ENDED_AT = '2026-12-27T10:00:07.000Z';

describe('applyConversationChange', () => {
  it('adds an entry after the others', () => {
    const message = generateUserMessage();
    const step = generateAgentStep();
    const conversation = generateConversation({ entries: [message] });

    const changed = applyConversationChange(conversation, { kind: 'entry-added', entry: step });

    assert.deepEqual(changed, { ...conversation, entries: [message, step] });
  });

  it('takes a step that starts again in place of the one with its id, and shows it last', () => {
    const message = generateUserMessage();
    const step = generateAgentStep({ failure: 'Too many requests.' });
    const again = generateAgentStep({ id: step.id });

    const changed = applyConversationChange(generateConversation({ entries: [step, message] }), { kind: 'entry-added', entry: again });

    assert.deepEqual(changed.entries, [message, again]);
  });

  it('takes the agent that reads the next message', () => {
    const conversation = generateConversation({ entries: [generateAgentStep({ agentName: 'build' })], agentId: 'build' });

    const changed = applyConversationChange(conversation, { kind: 'agent-switched', agentId: 'plan' });

    assert.deepEqual(changed, { ...conversation, agentId: 'plan' });
  });

  it('adds a part at the end of its step', () => {
    const text = generateAgentText();
    const call = generateToolCall();
    const step = generateAgentStep({ parts: [text] });

    const changed = applyConversationChange(generateConversation({ entries: [step] }), { kind: 'part-added', stepId: step.id, part: call });

    assert.deepEqual(changed.entries, [{ ...step, parts: [text, call] }]);
  });

  itParam(
    'adds what the agent writes to its ${value.kind}, and to no other part',
    [generateAgentText({ text: 'The count' }), generateAgentThought({ text: 'The count' })],
    (part) => {
      const other = generateAgentText();
      const step = generateAgentStep({ parts: [other, part] });
      const conversation = generateConversation({ entries: [step] });

      const changed = applyConversationChange(conversation, { kind: 'text-added', stepId: step.id, partId: part.id, text: ' is wrong.' });

      assert.deepEqual(changed.entries, [{ ...step, parts: [other, { ...part, text: 'The count is wrong.' }] }]);
    },
  );

  it('takes the whole text once it ended, in place of what came bit by bit', () => {
    const text = generateAgentText({ text: 'The cou' });
    const thought = generateAgentThought({ text: 'I loo' });
    const step = generateAgentStep({ parts: [thought, text] });
    const changes: ConversationChange[] = [
      { kind: 'text-ended', stepId: step.id, partId: thought.id, text: 'I look at the count.', endedAt: ENDED_AT },
      { kind: 'text-ended', stepId: step.id, partId: text.id, text: 'The count is wrong.', endedAt: ENDED_AT },
    ];

    const changed = changes.reduce(applyConversationChange, generateConversation({ entries: [step] }));

    assert.deepEqual(changed.entries, [
      {
        ...step,
        parts: [
          { ...thought, text: 'I look at the count.', endedAt: ENDED_AT },
          { ...text, text: 'The count is wrong.' },
        ],
      },
    ]);
  });

  it('changes only what it is told of a tool call', () => {
    const call = generateToolCall({ status: 'running', input: { path: 'src/count.ts' } });
    const other = generateToolCall();
    const step = generateAgentStep({ parts: [call, other] });
    const conversation = generateConversation({ entries: [step] });

    const changed = applyConversationChange(conversation, {
      kind: 'tool-call-changed',
      stepId: step.id,
      toolCallId: call.id,
      changes: { status: 'done', output: '12 lines' },
    });

    assert.deepEqual(changed.entries, [{ ...step, parts: [{ ...call, status: 'done', output: '12 lines' }, other] }]);
  });

  it('keeps why a step broke off', () => {
    const step = generateAgentStep();
    const next = generateAgentStep();

    const changed = applyConversationChange(generateConversation({ entries: [step, next] }), {
      kind: 'step-failed',
      stepId: step.id,
      failure: 'The connection was lost.',
    });

    assert.deepEqual(changed.entries, [{ ...step, failure: 'The connection was lost.' }, next]);
  });

  it('gives a message its place once the agent reads it, after what the agent said meanwhile', () => {
    const [first, second] = [generateUserMessage(), generateUserMessage()];
    const step = generateAgentStep();
    const changes: ConversationChange[] = [
      { kind: 'message-sent', message: first },
      { kind: 'message-sent', message: second },
      { kind: 'entry-added', entry: step },
      { kind: 'message-read', messageId: second.id },
    ];

    const changed = changes.reduce(applyConversationChange, generateConversation());

    assert.deepEqual(changed, generateConversation({ entries: [step, second], waitingMessages: [first] }));
  });

  it('forgets a message that the user takes back', () => {
    const [first, second] = [generateUserMessage(), generateUserMessage()];
    const conversation = generateConversation({ waitingMessages: [first, second] });

    const changed = applyConversationChange(conversation, { kind: 'message-taken-back', messageId: first.id });

    assert.deepEqual(changed, generateConversation({ waitingMessages: [second] }));
  });

  it('has what the agent asks until each one is closed', () => {
    const [first, second, third] = [generatePermissionRequest(), generateQuestionRequest(), generatePermissionRequest()];
    const changes: ConversationChange[] = [
      { kind: 'request-asked', request: first },
      { kind: 'request-asked', request: second },
      { kind: 'request-asked', request: third },
      { kind: 'request-closed', requestId: second.id },
    ];

    const changed = changes.reduce(applyConversationChange, generateConversation());

    assert.deepEqual(changed, generateConversation({ requests: [first, third] }));
  });

  it('tells whether the agent works, and since when until when it last did', () => {
    const [first, second, third] = [10, 11, 12].map((hour) => `2026-12-27T${hour}:00:00.000Z`) as [string, string, string];
    const step = generateAgentStep();
    const changes: ConversationChange[] = [
      generateWorkChange(true, first),
      { kind: 'entry-added', entry: step },
      generateWorkChange(false, second),
      generateWorkChange(true, third),
    ];

    const states = changes.map((_, index) => changes.slice(0, index + 1).reduce(applyConversationChange, generateConversation()));

    const run = generateAgentRun({ startedAt: first });
    assert.deepEqual(
      states.map(({ isWorking, lastRun }) => ({ isWorking, lastRun })),
      [
        { isWorking: true, lastRun: run },
        { isWorking: true, lastRun: run },
        { isWorking: false, lastRun: { ...run, endedAt: second } },
        { isWorking: true, lastRun: generateAgentRun({ startedAt: third, entryBefore: step.id }) },
      ],
    );
  });

  it('forgets a work that brought nothing, such as a message that OpenCode refused', () => {
    const conversation = generateConversation({ entries: [generateAgentStep()] });

    const changed = [generateWorkChange(true), generateWorkChange(false)].reduce(applyConversationChange, conversation);

    assert.deepEqual(changed, conversation);
  });

  it('takes what the conversation uses of its model', () => {
    const usage = { contextTokens: 76_000, contextLimit: 200_000, cost: 0.42 };

    const changed = applyConversationChange(generateConversation(), { kind: 'usage-changed', usage });

    assert.deepEqual(changed, generateConversation({ usage }));
  });

  it('tells which sub-agents work', () => {
    const working = generateConversation({ workingSubAgentIds: ['ses_2'] });

    const changed = applyConversationChange(working, { kind: 'sub-agents-changed', workingSubAgentIds: ['ses_2', 'ses_3'] });

    assert.deepEqual(changed, generateConversation({ workingSubAgentIds: ['ses_2', 'ses_3'] }));
  });

  it('takes the last steps of the work, and keeps them with the next message while one is left', () => {
    const [first, second] = [generateUserMessage(), generateUserMessage()];
    const todoList = [generateTodoItem({ status: 'done' }), generateTodoItem({ status: 'active' })];
    const doneList = todoList.map((step) => ({ ...step, status: 'done' as const }));
    const conversation = generateConversation({ waitingMessages: [first, second] });
    const steps: ConversationChange[][] = [
      [{ kind: 'todo-list-changed', todoList }],
      [{ kind: 'message-read', messageId: first.id }],
      [{ kind: 'todo-list-changed', todoList: doneList }],
      [{ kind: 'message-read', messageId: second.id }],
    ];

    const lists = steps.map(
      (_, index) =>
        steps
          .slice(0, index + 1)
          .flat()
          .reduce(applyConversationChange, conversation).todoList,
    );

    assert.deepEqual(lists, [todoList, todoList, doneList, []]);
  });

  it('drops the steps that are left with the first message after a stop', () => {
    const message = generateUserMessage();
    const conversation = generateConversation({
      entries: [generateAgentStep(), { kind: 'stopped-run', id: 'run-1' }],
      waitingMessages: [message],
      todoList: [generateTodoItem({ status: 'active' })],
    });

    const changed = applyConversationChange(conversation, { kind: 'message-read', messageId: message.id });

    assert.deepEqual(changed.todoList, []);
  });

  it('keeps the entries and the parts that do not change, so that the window does not draw them again', () => {
    const message = generateUserMessage();
    const text = generateAgentText();
    const call = generateToolCall();
    const step = generateAgentStep({ parts: [text, call] });

    const changed = applyConversationChange(generateConversation({ entries: [message, step] }), {
      kind: 'text-added',
      stepId: step.id,
      partId: text.id,
      text: '!',
    });

    const [keptMessage, changedStep] = changed.entries;
    assert.equal(keptMessage, message);
    assert.equal(changedStep?.kind === 'agent-step' && changedStep.parts[1], call);
  });

  itParam(
    'changes nothing for ${value.title}',
    [
      { title: 'a step that is not there', change: { kind: 'step-failed', stepId: 'gone', failure: 'Lost.' } },
      { title: 'a message that does not wait', change: { kind: 'message-read', messageId: 'gone' } },
    ] satisfies { title: string; change: ConversationChange }[],
    ({ change }) => {
      const conversation = generateConversation({ entries: [generateAgentStep()], waitingMessages: [generateUserMessage()] });

      const changed = applyConversationChange(conversation, change);

      assert.equal(changed, conversation);
    },
  );
});

describe('isUnstarted', () => {
  itParam(
    'is ${value.expected} for ${value.title}',
    [
      { title: 'a new conversation', conversation: generateConversation(), expected: true },
      {
        title: 'one where the user said something',
        conversation: generateConversation({ entries: [generateUserMessage()] }),
        expected: false,
      },
      { title: 'one that has just got its first message', conversation: generateConversation({ isWorking: true }), expected: false },
      {
        title: 'one whose first message waits',
        conversation: generateConversation({ waitingMessages: [generateUserMessage()] }),
        expected: false,
      },
    ],
    ({ conversation, expected }) => {
      const isNew = isUnstarted(conversation);

      assert.equal(isNew, expected);
    },
  );
});
