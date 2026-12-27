import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { itParam } from '#test-support/it-param.ts';
import { createIdleAgent } from '#test-support/running-agent.ts';
import { answerPermission, answerQuestions, sendMessage, stopAgent, takeBackMessage } from './act-on-conversation.ts';
import type { OpenConversations } from './open-conversations.ts';
import type { RunningAgent } from './ports.ts';

const PROJECT_ID = 'project-1';
type Dependencies = Parameters<typeof sendMessage>[0];

const ACTIONS: { title: string; act(dependencies: Dependencies): Promise<void>; call: [keyof RunningAgent, ...unknown[]] }[] = [
  {
    title: 'a message of the user',
    act: (dependencies) => sendMessage(dependencies, PROJECT_ID, 'Fix the count.'),
    call: ['send', 'Fix the count.'],
  },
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

// The conversation of the project, whose agent keeps the calls that it gets.
function setUp() {
  const calls: unknown[][] = [];
  const keep =
    (method: keyof RunningAgent) =>
    async (...args: unknown[]) =>
      void calls.push([method, ...args]);
  const agent = createIdleAgent({
    send: keep('send'),
    takeBack: keep('takeBack'),
    stop: keep('stop'),
    answerPermission: keep('answerPermission'),
    answerQuestions: keep('answerQuestions'),
  });
  const find: OpenConversations['find'] = (projectId) =>
    projectId === PROJECT_ID
      ? Promise.resolve({ agent, read: () => ({ conversation: agent.conversation, changeNumber: 1 }), restartOnceIdle: () => {} })
      : undefined;
  return { dependencies: { openConversations: { find } }, calls };
}
