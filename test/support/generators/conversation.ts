import type { AgentStep, AgentText, AgentThought, Conversation, ToolCall, UserMessage } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateConversation(overrides: Partial<Conversation> = {}): Conversation {
  return { entries: [], waitingMessages: [], isWorking: false, ...overrides };
}

export function generateUserMessage(overrides: Partial<UserMessage> = {}): UserMessage {
  const number = generateNumber();
  return {
    kind: 'user-message',
    id: `message-${number}`,
    text: `Fix the count ${number}.`,
    ...overrides,
  };
}

export function generateAgentStep(overrides: Partial<AgentStep> = {}): AgentStep {
  return {
    kind: 'agent-step',
    id: `step-${generateNumber()}`,
    agentName: 'build',
    model: 'anthropic/claude-sonnet-5-6',
    variant: null,
    parts: [],
    failure: null,
    ...overrides,
  };
}

export function generateAgentText(overrides: Partial<AgentText> = {}): AgentText {
  const number = generateNumber();
  return { kind: 'text', id: `text-${number}`, text: `The count is wrong in file ${number}.`, ...overrides };
}

// A thought that the agent has not ended.
export function generateAgentThought(overrides: Partial<AgentThought> = {}): AgentThought {
  const number = generateNumber();
  return {
    kind: 'thought',
    id: `thought-${number}`,
    text: `I look at file ${number}.`,
    startedAt: '2026-12-27T10:00:01.000Z',
    endedAt: null,
    ...overrides,
  };
}

export function generateToolCall(overrides: Partial<ToolCall> = {}): ToolCall {
  const number = generateNumber();
  return {
    kind: 'tool-call',
    id: `call-${number}`,
    toolName: 'read',
    status: 'running',
    input: { path: `src/count-${number}.ts` },
    output: '',
    ...overrides,
  };
}
