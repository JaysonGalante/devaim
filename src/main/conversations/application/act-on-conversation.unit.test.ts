import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Conversation, DevaimRequest } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { generateConversation, generateMessageDraft, generateUserMessage } from '#test-support/generators/conversation.ts';
import { itParam } from '#test-support/it-param.ts';
import { createIdleAgent, createIdleConversation } from '#test-support/running-agent.ts';
import {
  answerPermission,
  answerQuestions,
  findProjectFiles,
  readSubAgent,
  sendMessage,
  sendToAgent,
  startOnBrief,
  stopAgent,
  switchAgent,
  takeBackMessage,
} from './act-on-conversation.ts';
import type { OpenConversations } from './open-conversations.ts';
import type { RunningAgent } from './ports.ts';

const PROJECT_ID = 'project-1';
const UNSTARTED = generateConversation({
  choices: { agents: [{ id: 'plan', name: 'Plan', description: '' }], commands: [{ kind: 'command', name: 'greet', description: '' }] },
});
const STARTED = generateConversation({ ...UNSTARTED, entries: [generateUserMessage()] });
const FIX: DevaimRequest = { kind: 'fix', subject: 'The new fix' };
type Dependencies = Parameters<typeof sendMessage>[0];

const ACTIONS: { title: string; act(dependencies: Dependencies): Promise<void>; call: [keyof RunningAgent, ...unknown[]] }[] = [
  {
    title: 'a message of the user',
    act: (dependencies) => sendMessage(dependencies, PROJECT_ID, generateMessageDraft({ text: 'Fix the count.' })),
    call: ['send', { text: 'Fix the count.' }],
  },
  {
    title: 'a command of the user',
    act: (dependencies) => sendMessage(dependencies, PROJECT_ID, generateMessageDraft({ text: '/greet Eve' })),
    call: ['runCommand', { name: 'greet', words: 'Eve' }],
  },
  {
    title: 'a message of devaim as it is, even when it starts as a command',
    act: (dependencies) => sendToAgent(dependencies, PROJECT_ID, { text: '/greet the new fix', request: FIX }),
    call: ['send', { text: '/greet the new fix', request: FIX }],
  },
  { title: 'another agent', act: (dependencies) => switchAgent(dependencies, PROJECT_ID, 'plan'), call: ['switchAgent', 'plan'] },
  {
    title: 'a message to take back',
    act: (dependencies) => takeBackMessage(dependencies, PROJECT_ID, 'msg_1'),
    call: ['takeBack', 'msg_1'],
  },
  { title: 'a stop', act: (dependencies) => stopAgent(dependencies, PROJECT_ID), call: ['stop'] },
  {
    title: 'the answer to a permission',
    act: (dependencies) => answerPermission(dependencies, PROJECT_ID, { requestId: 'per_1', answer: { kind: 'once' } }),
    call: ['answerPermission', 'per_1', { kind: 'once' }],
  },
  {
    title: 'the answers to questions',
    act: (dependencies) => answerQuestions(dependencies, PROJECT_ID, { requestId: 'frm_1', answers: { q0: ['Sent'] } }),
    call: ['answerQuestions', 'frm_1', { q0: ['Sent'] }],
  },
];

describe('the actions on a conversation', () => {
  itParam('give ${value.title} to the agent of the project', ACTIONS, async ({ act, call }) => {
    const { dependencies, calls } = setUp();

    await act(dependencies);

    assert.deepEqual(calls, [call]);
  });

  itParam('ask to start the agent first, for ${value.title}', ACTIONS, async ({ act }) => {
    const dependencies: Dependencies = { openConversations: { find: () => undefined } };

    await assert.rejects(() => act(dependencies), new UserFacingError('errors.terminals.agentNotRunning'));
  });
});

describe('startOnBrief', () => {
  itParam(
    'gives the brief to the agent of ${value.title}',
    [
      {
        title: 'a new conversation',
        conversation: UNSTARTED,
        calls: [['send', { text: 'Read .devaim/brief.md and follow it.', request: { kind: 'start', subject: null } }]],
      },
      { title: 'no conversation where the user has said something', conversation: STARTED, calls: [] },
    ],
    async ({ conversation, calls: expected }) => {
      const { dependencies, calls } = setUp(conversation);

      await startOnBrief(dependencies, PROJECT_ID);

      assert.deepEqual(calls, expected);
    },
  );
});

describe('switchAgent', () => {
  it('refuses an agent that OpenCode does not have, as each run would then fail', async () => {
    const { dependencies, calls } = setUp();

    await assert.rejects(
      () => switchAgent(dependencies, PROJECT_ID, 'gone'),
      new UserFacingError('errors.agents.agentGone', { agent: 'gone' }),
    );

    assert.deepEqual(calls, []);
  });
});

describe('readSubAgent', () => {
  it('gives what the agent of the project knows of its sub-agent', async () => {
    const entries = [generateUserMessage()];
    const agent = createIdleAgent({ readSubAgent: async (subAgentId) => (subAgentId === 'ses_2' ? entries : []) });
    const openConversations = { find: async () => createIdleConversation(agent) };

    const read = await readSubAgent({ openConversations }, PROJECT_ID, 'ses_2');

    assert.equal(read, entries);
  });
});

describe('findProjectFiles', () => {
  it('gives what the agent finds in the folder of the project', async () => {
    const { dependencies, calls } = setUp();

    const found = await findProjectFiles(dependencies, PROJECT_ID, 'count');

    assert.deepEqual({ found, calls }, { found: [{ kind: 'file', path: 'src/count.ts' }], calls: [['findFiles', 'count']] });
  });
});

// The conversation of the project, whose agent keeps the calls that it gets.
function setUp(conversation: Conversation = STARTED) {
  const calls: unknown[][] = [];
  const keep =
    (method: keyof RunningAgent) =>
    async (...args: unknown[]) =>
      void calls.push([method, ...args]);
  const agent = createIdleAgent({
    conversation,
    send: keep('send'),
    runCommand: keep('runCommand'),
    switchAgent: keep('switchAgent'),
    async findFiles(query) {
      calls.push(['findFiles', query]);
      return [{ kind: 'file', path: 'src/count.ts' }];
    },
    takeBack: keep('takeBack'),
    stop: keep('stop'),
    answerPermission: keep('answerPermission'),
    answerQuestions: keep('answerQuestions'),
  });
  const find: OpenConversations['find'] = (projectId) =>
    projectId === PROJECT_ID ? Promise.resolve(createIdleConversation(agent)) : undefined;
  return { dependencies: { openConversations: { find } }, calls };
}
