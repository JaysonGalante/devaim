import { describe, expect, it } from 'vitest';
import {
  generateAgentRun,
  generateAgentStep,
  generateConversation,
  generatePermissionRequest,
  generateTodoItem,
  generateUserMessage,
} from '#test-support/generators/conversation.ts';
import type { Conversation, TodoItem } from '#shared/contract';
import { renderEnglish } from '#shared/i18n/render-text.ts';
import { describeProgress, findContextShare, findRunState, isNearlyFull } from './run.ts';

const STOP = { kind: 'stopped-run', id: 'run-1' } as const;
const FAILURE = { kind: 'failed-run', id: 'run-2', reason: 'Quota exceeded' } as const;

describe('findRunState', () => {
  it.each([
    { title: 'an agent that has not started', agent: 'not-started', conversation: {}, expected: 'not-started' },
    { title: 'an agent that starts', agent: 'starting', conversation: {}, expected: 'starting' },
    { title: 'an agent that ended', agent: 'ended', conversation: { entries: [generateAgentStep()] }, expected: 'ended' },
    { title: 'an agent that works', agent: 'running', conversation: { isWorking: true }, expected: 'working' },
    {
      title: 'an agent that asks something while it works',
      agent: 'running',
      conversation: { isWorking: true, requests: [generatePermissionRequest()] },
      expected: 'waiting',
    },
    { title: 'an answer', agent: 'running', conversation: { entries: [generateAgentStep()] }, expected: 'done' },
    { title: 'a summary', agent: 'running', conversation: { entries: [{ kind: 'summary', id: 'summary-1' }] }, expected: 'done' },
    { title: 'a stop', agent: 'running', conversation: { entries: [generateAgentStep(), STOP] }, expected: 'stopped' },
    { title: 'a failure', agent: 'running', conversation: { entries: [generateAgentStep(), FAILURE] }, expected: 'failed' },
    { title: 'a message without an answer', agent: 'running', conversation: { entries: [generateUserMessage()] }, expected: 'ready' },
    { title: 'a new conversation', agent: 'running', conversation: {}, expected: 'ready' },
  ] as const)('is $expected after $title', ({ agent, conversation, expected }) => {
    const state = findRunState(agent, generateConversation({ lastRun: generateAgentRun(), ...(conversation as Partial<Conversation>) }));

    expect(state).toBe(expected);
  });

  it.each([generateAgentStep(), STOP, FAILURE])('is ready when what ended is from before this agent started: $kind', (entry) => {
    const state = findRunState('running', generateConversation({ entries: [entry], lastRun: null }));

    expect(state).toBe('ready');
  });
});

describe('describeProgress', () => {
  it.each([
    { statuses: '', isWorking: true, expected: null },
    { statuses: 'done active pending', isWorking: true, expected: ['step 2 of 3', '2 of 3'] },
    { statuses: 'done pending pending', isWorking: true, expected: ['step 2 of 3', '2 of 3'] },
    { statuses: 'done active pending', isWorking: false, expected: ['1 of 3 steps done', '1 of 3'] },
    { statuses: 'done done', isWorking: true, expected: ['2 of 2 steps done', '2 of 2'] },
  ])('says where the agent is in "$statuses", while it works: $isWorking', ({ statuses, isWorking, expected }) => {
    const steps = statuses.split(' ').filter(Boolean) as Array<TodoItem['status']>;

    const progress = describeProgress(
      steps.map((status) => generateTodoItem({ status })),
      isWorking,
    );

    expect(progress && [progress.label, progress.short].map(renderEnglish)).toEqual(expected);
  });
});

describe('findContextShare', () => {
  it.each([
    { contextTokens: 76_000, contextLimit: 200_000, expected: 0.38 },
    { contextTokens: 200_000, contextLimit: 200_000, expected: 1 },
    { contextTokens: 854_000, contextLimit: 200_000, expected: null },
    { contextTokens: 76_000, contextLimit: null, expected: null },
    { contextTokens: null, contextLimit: 200_000, expected: null },
  ])('gives $expected for $contextTokens tokens of $contextLimit', ({ expected, ...usage }) => {
    const share = findContextShare({ ...usage, cost: 0 });

    expect(share).toBe(expected);
  });
});

describe('isNearlyFull', () => {
  it.each([
    [0.79, false],
    [0.8, true],
  ])('says of a context used at %s: %s', (share, expected) => {
    expect(isNearlyFull(share)).toBe(expected);
  });
});
