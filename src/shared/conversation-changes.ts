import type {
  AgentRun,
  AgentStep,
  AgentStepPart,
  Conversation,
  ConversationChange,
  ImplementationState,
  ProjectPromptHandoff,
  TodoItem,
  UserMessage,
} from './contract/index.ts';
import { UnreachableCaseError } from './errors.ts';

// The agent of the config that OpenCode gives a session until the user chooses another one.
export const DEFAULT_AGENT_ID = 'build';

export const EMPTY_CONVERSATION: Conversation = {
  entries: [],
  waitingMessages: [],
  requests: [],
  isWorking: false,
  lastRun: null,
  workingSubAgentIds: [],
  todoList: [],
  usage: { contextTokens: null, contextLimit: null, cost: 0 },
  agentId: DEFAULT_AGENT_ID,
  choices: { agents: [], commands: [] },
};

// Nothing was said yet, and nothing is about to be: the user has not started the conversation. OpenCode tells of the first message a
// little after it has it, but the agent works from then on.
export function isUnstarted({ entries, waitingMessages, isWorking }: Conversation): boolean {
  return entries.length === 0 && waitingMessages.length === 0 && !isWorking;
}

// A rejected transcript stays available for an explicit retry. It is not waiting for automatic delivery.
export function isPendingHandoff(handoff: ProjectPromptHandoff): handoff is ProjectPromptHandoff & { transcript: string } {
  return handoff.transcript !== null && !handoff.failed;
}

export function findImplementationRequest(conversation: Conversation, implementationId: string): ImplementationState | 'queued' | null {
  const { entries, waitingMessages } = conversation;
  const states = conversation.implementations;
  if (states && Object.hasOwn(states, implementationId)) return states[implementationId]!;
  const isRequest = ({ request }: Conversation['waitingMessages'][number]) =>
    request?.kind === 'implement-plan' && request.implementationId === implementationId;
  if (entries.some((entry) => entry.kind === 'user-message' && isRequest(entry))) return 'delivered';
  return waitingMessages.some(isRequest) ? 'queued' : null;
}

export function hasQueuedImplementation(waitingMessages: readonly UserMessage[]): boolean {
  return waitingMessages.some(({ request }) => request?.kind === 'implement-plan');
}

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
    case 'implementation-changed':
      return { ...conversation, implementations: { ...conversation.implementations, [change.implementationId]: change.state } };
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
      return { ...conversation, isWorking: change.isWorking, lastRun: followRun(conversation, change) };
    case 'sub-agents-changed':
      return { ...conversation, workingSubAgentIds: change.workingSubAgentIds };
    case 'todo-list-changed':
      return { ...conversation, todoList: change.todoList };
    case 'usage-changed':
      return { ...conversation, usage: change.usage };
    case 'agent-switched':
      return { ...conversation, agentId: change.agentId };
    case 'choices-changed':
      return { ...conversation, choices: change.choices };
    default:
      throw new UnreachableCaseError(change);
  }
}

// A work that brought no entry was none, such as a message that OpenCode refused.
function followRun({ lastRun, entries }: Conversation, { isWorking, at }: { isWorking: boolean; at: string }): AgentRun | null {
  const lastEntry = entries.at(-1)?.id ?? null;
  if (isWorking) return { startedAt: at, endedAt: null, entryBefore: lastEntry };
  if (!lastRun || lastRun.entryBefore === lastEntry) return null;
  return { ...lastRun, endedAt: lastRun.endedAt ?? at };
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
    // After a stop, the agent gives its steps again if it goes on.
    todoList: conversation.entries.at(-1)?.kind === 'stopped-run' ? [] : dropDoneList(conversation.todoList),
  };
}

// A list that is all done was about what the user asked before.
export function dropDoneList(todoList: TodoItem[]): TodoItem[] {
  return todoList.length > 0 && todoList.every(({ status }) => status === 'done') ? [] : todoList;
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
