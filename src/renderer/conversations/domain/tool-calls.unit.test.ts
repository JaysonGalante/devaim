import { describe, expect, it } from 'vitest';
import { joinTexts, text } from '#shared/i18n/text.ts';
import { generateToolCall } from '#test-support/generators/conversation.ts';
import { describeToolCalls, describeToolTarget, isRunning } from './tool-calls.ts';

const callTools = (...toolNames: string[]) => toolNames.map((toolName) => generateToolCall({ toolName }));

describe('describeToolCalls()', () => {
  it.each([
    { calls: callTools('read'), parts: [text('conversations.tool.read')] },
    { calls: callTools('read', 'read'), parts: [text('conversations.tool.readMany', { count: 2 })] },
    {
      calls: callTools('read', 'grep', 'read', 'glob', 'shell'),
      parts: [
        text('conversations.tool.readMany', { count: 2 }),
        text('conversations.tool.searchedMany', { count: 2 }),
        text('conversations.tool.ran'),
      ],
    },
    { calls: callTools('question'), parts: [text('conversations.tool.question')] },
    { calls: callTools('trello_get_card'), parts: [text('conversations.tool.used', { tool: 'trello_get_card' })] },
    { calls: callTools('trello_get_card', 'execute'), parts: [text('conversations.tool.usedMany', { count: 2 })] },
  ])('counts what the agent did, in the order that it began ($parts.length kinds)', ({ calls, parts }) => {
    expect(describeToolCalls(calls)).toEqual(joinTexts(parts, ' · '));
  });
});

describe('isRunning()', () => {
  it.each([
    { status: 'being-written', isWorking: true, expected: true },
    { status: 'running', isWorking: true, expected: true },
    { status: 'running', isWorking: false, expected: false },
    { status: 'done', isWorking: true, expected: false },
    { status: 'failed', isWorking: true, expected: false },
  ] as const)('says $expected for a call that is $status, while the agent works: $isWorking', ({ status, isWorking, expected }) => {
    expect(isRunning(generateToolCall({ status }), isWorking)).toBe(expected);
  });
});

describe('describeToolTarget()', () => {
  it.each([
    { input: { path: 'src/count.ts', limit: 20 }, target: 'src/count.ts' },
    { input: { command: 'npm test', description: 'Run the tests' }, target: 'npm test' },
    { input: { pattern: 'invite', path: '' }, target: 'invite' },
    { input: { prompt: 'Count the invitations.', description: 'Count' }, target: 'Count' },
    { input: { count: 3 }, target: null },
    { input: {}, target: null },
  ])('gives $target for $input', ({ input, target }) => {
    expect(describeToolTarget(generateToolCall({ input }))).toBe(target);
  });
});
