import type {
  AgentRun,
  AgentStep,
  AgentText,
  AgentThought,
  Conversation,
  ConversationChange,
  FileEdit,
  MessageDraft,
  PermissionRequest,
  QuestionRequest,
  TodoItem,
  ToolCall,
  UserMessage,
} from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    entries: [],
    waitingMessages: [],
    requests: [],
    isWorking: false,
    workingSubAgentIds: [],
    todoList: [],
    lastRun: null,
    usage: { contextTokens: null, contextLimit: null, cost: 0 },
    agentId: 'build',
    choices: { agents: [], commands: [] },
    ...overrides,
  };
}

export function generateUserMessage(overrides: Partial<UserMessage> = {}): UserMessage {
  const number = generateNumber();
  return {
    kind: 'user-message',
    id: `message-${number}`,
    text: `Fix the count ${number}.`,
    attachments: [],
    request: null,
    ...overrides,
  };
}

export function generateMessageDraft(overrides: Partial<MessageDraft> = {}): MessageDraft {
  return { text: `Fix the count ${generateNumber()}.`, files: [], ...overrides };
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
    media: [],
    edits: [],
    subAgentId: null,
    ...overrides,
  };
}

// The agent changed one line of a file.
export function generateFileEdit(overrides: Partial<FileEdit> = {}): FileEdit {
  const number = generateNumber();
  return {
    kind: 'changed',
    path: `/worktrees/project/src/count-${number}.ts`,
    diff: `@@ -1,2 +1,2 @@\n-export const sent = ${number};\n+export const sent = ${number + 1};\n export const accepted = 2;\n`,
    lines: { added: 1, removed: 1 },
    ...overrides,
  };
}

// The agent works since then, unless the test says when it stopped.
export function generateAgentRun(overrides: Partial<AgentRun> = {}): AgentRun {
  return { startedAt: '2026-12-27T10:00:00.000Z', endedAt: null, entryBefore: null, ...overrides };
}

export function generateWorkChange(isWorking: boolean, at = '2026-12-27T10:00:00.000Z'): ConversationChange {
  return { kind: 'work-changed', isWorking, at };
}

export function generateTodoItem(overrides: Partial<TodoItem> = {}): TodoItem {
  return { title: `Check file ${generateNumber()}`, status: 'pending', ...overrides };
}

// The agent asks to run the tests of a file.
export function generatePermissionRequest(overrides: Partial<PermissionRequest> = {}): PermissionRequest {
  const number = generateNumber();
  return {
    kind: 'permission',
    id: `permission-${number}`,
    action: 'shell',
    resources: [`npx vitest run src/count-${number}.ts`],
    input: { command: `npx vitest run src/count-${number}.ts` },
    allowedForAlways: ['npx vitest *'],
    ...overrides,
  };
}

// The agent asks one question, with two options.
export function generateQuestionRequest(overrides: Partial<QuestionRequest> = {}): QuestionRequest {
  const number = generateNumber();
  return {
    kind: 'question',
    id: `question-${number}`,
    questions: [
      {
        id: 'q0',
        title: 'Total',
        text: `Which total do you mean in file ${number}?`,
        options: [
          { value: 'Sent', label: 'Sent', description: 'The invitations sent' },
          { value: 'Accepted', label: 'Accepted', description: 'The invitations accepted' },
        ],
        canChooseSeveral: false,
        takesOwnWords: true,
      },
    ],
    ...overrides,
  };
}
