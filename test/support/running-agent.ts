import type { OpenConversation } from '#main/conversations/application/open-conversations.ts';
import type { RunningAgent } from '#main/conversations/application/ports.ts';
import { generateConversation } from './generators/conversation.ts';

// An agent that does nothing, but for what a test gives.
export function createIdleAgent(overrides: Partial<RunningAgent> = {}): RunningAgent {
  const doNothing = async () => {};
  return {
    conversation: generateConversation(),
    send: doNothing,
    runCommand: doNothing,
    switchAgent: doNothing,
    findFiles: async () => [],
    readMedia: async () => null,
    readSubAgent: async () => [],
    switchModel: doNothing,
    takeBack: doNothing,
    cancelImplementation: async () => true,
    stop: doNothing,
    answerPermission: doNothing,
    answerQuestions: doNothing,
    close: doNothing,
    ...overrides,
  };
}

// The conversation of such an agent, which is open.
export function createIdleConversation(agent: RunningAgent, overrides: Partial<OpenConversation> = {}): OpenConversation {
  return {
    agent,
    read: () => ({ conversation: agent.conversation, changeNumber: 1 }),
    restartOnceIdle: () => {},
    hasRestart: () => false,
    stop: agent.stop,
    waitForStop: async () => {},
    ...overrides,
  };
}
