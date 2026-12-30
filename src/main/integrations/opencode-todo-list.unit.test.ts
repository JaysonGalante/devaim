import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SessionMessageInfo } from '@opencode/client';
import type { TodoItem } from '#shared/contract';
import { OPENCODE_EVENT_TIME } from '#test-support/generators/opencode-api.ts';
import { itParam } from '#test-support/it-param.ts';
import { describeTodoList, parseTodoList } from './opencode-todo-list.ts';

const TIME = { created: OPENCODE_EVENT_TIME };
const STARTED: TodoItem[] = [
  { title: 'Read the limit', status: 'done' },
  { title: 'Add a test', status: 'active' },
];
const DONE = STARTED.map((step): TodoItem => ({ ...step, status: 'done' }));

describe('parseTodoList', () => {
  it('gives the steps in their order, without what the tool does not ask for', () => {
    const list = parseTodoList({ steps: STARTED.map((step) => ({ ...step, note: 'Soon' })) });

    assert.deepEqual(list, STARTED);
  });

  itParam(
    'gives none for ${value.title}',
    [
      { title: 'no steps', input: {} },
      { title: 'steps in words', input: { steps: 'Read, then test' } },
      { title: 'a step without a title', input: { steps: [{ status: 'done' }] } },
      { title: 'another status', input: { steps: [{ title: 'Add a test', status: 'toString' }] } },
      { title: 'an empty step', input: { steps: [null] } },
      { title: 'one step that is wrong among good ones', input: { steps: [...STARTED, { title: 'Run the tests' }] } },
    ],
    ({ input }) => {
      const list = parseTodoList(input);

      assert.equal(list, null);
    },
  );
});

describe('describeTodoList', () => {
  itParam(
    'gives ${value.title}',
    [
      { title: 'no list to an agent that made none', messages: [ask()], expected: [] },
      { title: 'the last list', messages: [ask(), call(STARTED), call(DONE)], expected: DONE },
      { title: 'the list before one that the tool refused', messages: [ask(), call(STARTED), call('Done')], expected: STARTED },
      { title: 'the list that is not done, once the user said more', messages: [ask(), call(STARTED), ask()], expected: STARTED },
      { title: 'no list once the user said more, after one that is done', messages: [ask(), call(DONE), ask()], expected: [] },
      { title: 'the list that a stop left', messages: [ask(), call(STARTED), end('interrupted')], expected: STARTED },
      { title: 'no list once the user said more after a stop', messages: [ask(), call(STARTED), end('interrupted'), ask()], expected: [] },
      {
        title: 'the list that is not done after a failure',
        messages: [ask(), call(STARTED), end('interrupted'), end('failed'), ask()],
        expected: STARTED,
      },
      {
        title: 'the list of an agent that went on by itself after a stop',
        messages: [ask(), call(DONE), end('interrupted'), call(STARTED), ask()],
        expected: STARTED,
      },
      { title: 'the list of its own tool only', messages: [ask(), call(STARTED, 'crm_todo')], expected: [] },
    ],
    ({ messages, expected }) => {
      const list = describeTodoList(messages);

      assert.deepEqual(list, expected);
    },
  );
});

function ask(): SessionMessageInfo {
  return { type: 'user', id: 'msg_user', time: TIME, text: 'Fix the count.' } as SessionMessageInfo;
}

function end(outcome: string): SessionMessageInfo {
  return { type: 'idle', id: 'msg_end', time: TIME, outcome } as unknown as SessionMessageInfo;
}

function call(steps: unknown, name = 'todo'): SessionMessageInfo {
  const state = { status: 'completed', input: { steps }, content: [] };
  return {
    type: 'assistant',
    id: 'msg_step',
    time: TIME,
    content: [{ type: 'tool', id: 'call_1', name, time: TIME, state }],
  } as unknown as SessionMessageInfo;
}
