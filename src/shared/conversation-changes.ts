import type { AgentStep, AgentStepPart, Conversation, ConversationChange } from './contract/index.ts';
import { UnreachableCaseError } from './errors.ts';

export const EMPTY_CONVERSATION: Conversation = { entries: [], waitingMessages: [], requests: [], isWorking: false };

// The conversation once something changed in it. The main process and the window both follow a conversation this way. What
// does not change stays the same object, so the window draws only the rest. A change of what is not there changes nothing.
export function applyConversationChange(conversation: Conversation, change: ConversationChange): Conversation {
  switch (change.kind) {
    case 'entry-added':
      return { ...conversation, entries: [...conversation.entries.filter(({ id }) => id !== change.entry.id), change.entry] };
    case 'part-added':
      return changeStep(conversation, change.stepId, (step) => ({ ...step, parts: [...step.parts, change.part] }));
    case 'text-added':
      return changePart(conversation, change.stepId, change.partId, (part) =>
        part.kind === 'tool-call' ? part : { ...part, text: part.text + change.text },
      );
    case 'text-ended':
      return changePart(conversation, change.stepId, change.partId, (part) => endText(part, change));
    case 'tool-call-changed':
      return changePart(conversation, change.stepId, change.toolCallId, (part) =>
        part.kind === 'tool-call' ? { ...part, ...change.changes } : part,
      );
    case 'step-failed':
      return changeStep(conversation, change.stepId, (step) => ({ ...step, failure: change.failure }));
    case 'message-sent':
      return { ...conversation, waitingMessages: [...conversation.waitingMessages, change.message] };
    case 'message-read':
      return readMessage(conversation, change.messageId);
    case 'message-taken-back':
      return { ...conversation, waitingMessages: conversation.waitingMessages.filter(({ id }) => id !== change.messageId) };
    case 'request-asked':
      return { ...conversation, requests: [...conversation.requests, change.request] };
    case 'request-closed':
      return { ...conversation, requests: conversation.requests.filter(({ id }) => id !== change.requestId) };
    case 'work-changed':
      return { ...conversation, isWorking: change.isWorking };
    default:
      throw new UnreachableCaseError(change);
  }
}

function endText(part: AgentStepPart, { text, endedAt }: { text: string; endedAt: string }): AgentStepPart {
  switch (part.kind) {
    case 'text':
      return { ...part, text };
    case 'thought':
      return { ...part, text, endedAt };
    case 'tool-call':
      return part;
    default:
      throw new UnreachableCaseError(part);
  }
}

// A message takes its place in the conversation when the agent reads it, after what the agent said meanwhile.
function readMessage(conversation: Conversation, messageId: string): Conversation {
  const message = conversation.waitingMessages.find(({ id }) => id === messageId);
  if (!message) return conversation;
  return {
    ...conversation,
    entries: [...conversation.entries, message],
    waitingMessages: conversation.waitingMessages.filter((one) => one !== message),
  };
}

function changePart(
  conversation: Conversation,
  stepId: string,
  partId: string,
  change: (part: AgentStepPart) => AgentStepPart,
): Conversation {
  return changeStep(conversation, stepId, (step) => ({
    ...step,
    parts: step.parts.map((part) => (part.id === partId ? change(part) : part)),
  }));
}

// The step that changes is among the last entries, so the search starts there.
function changeStep(conversation: Conversation, stepId: string, change: (step: AgentStep) => AgentStep): Conversation {
  const index = conversation.entries.findLastIndex(({ id }) => id === stepId);
  const step = conversation.entries[index];
  if (step?.kind !== 'agent-step') return conversation;
  return { ...conversation, entries: conversation.entries.with(index, change(step)) };
}
