import type { RunningAgent } from '#main/conversations/application/ports.ts';
import { generateConversation } from './generators/conversation.ts';

// An agent that does nothing, but for what a test gives.
export function createIdleAgent(overrides: Partial<RunningAgent> = {}): RunningAgent {
  const doNothing = async () => {};
  return {
    conversation: generateConversation(),
    send: doNothing,
    switchModel: doNothing,
    takeBack: doNothing,
    stop: doNothing,
    answerPermission: doNothing,
    answerQuestions: doNothing,
    close: doNothing,
    ...overrides,
  };
}
