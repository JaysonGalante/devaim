// The conversation of a project with its agent, in the words of devaim. No type of the program that runs the agent is here,
// such as OpenCode, so that another program can hold the same conversation.
export interface Conversation {
  // From the oldest to the latest.
  entries: ConversationEntry[];
  // What the user sent and the agent has not read yet, in the same order.
  waitingMessages: UserMessage[];
  // What the agent asks the user, or one of its sub-agents, in the same order. Each one stops until the user answers.
  requests: AgentRequest[];
  // Whether the agent works, or one of its sub-agents.
  isWorking: boolean;
}

// What the window gets when it opens a conversation. A change with this number or a lower one is in it already.
export interface OpenedConversation {
  conversation: Conversation;
  changeNumber: number;
}

// The numbers of the changes only go up, from one start of an agent to the next too.
export interface NumberedChange {
  changeNumber: number;
  change: ConversationChange;
}

export type ConversationEntry = UserMessage | AgentStep | StoppedRun | FailedRun | ConversationSummary;

export interface UserMessage {
  kind: 'user-message';
  id: string;
  text: string;
}

// One answer of the model. When it calls tools, another step follows, which reads what they gave.
export interface AgentStep {
  kind: 'agent-step';
  id: string;
  // The agent of the config that answers, such as "build" or "plan".
  agentName: string;
  model: string;
  variant: string | null;
  parts: AgentStepPart[];
  // Why the answer broke off, such as a lost connection. The agent then tries again, or its run fails.
  failure: string | null;
}

export type AgentStepPart = AgentText | AgentThought | ToolCall;

export interface AgentText {
  kind: 'text';
  id: string;
  text: string;
}

export interface AgentThought {
  kind: 'thought';
  id: string;
  text: string;
  startedAt: string;
  // Null while the agent thinks, or when it ended in the middle of the thought.
  endedAt: string | null;
}

export interface ToolCall {
  kind: 'tool-call';
  id: string;
  toolName: string;
  // A call is being written until its input is whole. After a crash of the agent, the call keeps
  // its last status: it runs only while the conversation works.
  status: ToolCallStatus;
  input: Record<string, unknown>;
  // What the tool gave, or why it failed.
  output: string;
}

export type ToolCallStatus = 'being-written' | 'running' | 'done' | 'failed';

// The user stopped the agent, or refused what it asked for.
export interface StoppedRun {
  kind: 'stopped-run';
  id: string;
}

export interface FailedRun {
  kind: 'failed-run';
  id: string;
  reason: string;
}

// From here on, the agent knows what came before by a summary only.
export interface ConversationSummary {
  kind: 'summary';
  id: string;
}

export type AgentRequest = PermissionRequest | QuestionRequest;

export interface PermissionRequest {
  kind: 'permission';
  id: string;
  // What the agent wants to do, such as "shell" or "edit", and on what, such as a command or a path.
  action: string;
  resources: string[];
  // What the agent gave to its tool, such as the whole command: the resources are only the pieces that the rules are about. Empty when
  // no tool asks.
  input: Record<string, unknown>;
  // What an answer for always allows from then on, in the whole repository, such as "npx vitest *". Empty when it cannot.
  allowedForAlways: string[];
}

export interface QuestionRequest {
  kind: 'question';
  id: string;
  questions: AgentQuestion[];
}

export interface AgentQuestion {
  id: string;
  title: string;
  text: string;
  options: QuestionOption[];
  canChooseSeveral: boolean;
  // Whether the user can answer in their own words too.
  takesOwnWords: boolean;
}

export interface QuestionOption {
  value: string;
  label: string;
  description: string;
}

// A denial stops who asks: the agent, or its sub-agent alone, and the agent then goes on. With a reason, who asks goes on and reads it.
export type PermissionAnswer = { kind: 'once' } | { kind: 'always' } | { kind: 'denied'; reason: string | null };

// What the user chose or wrote for each question, by its id.
export type QuestionAnswers = Record<string, string[]>;

export type ConversationChange =
  // An entry comes last. It takes the place of the one with its id, as a step that starts again has the same.
  | { kind: 'entry-added'; entry: ConversationEntry }
  | { kind: 'part-added'; stepId: string; part: AgentStepPart }
  // The agent wrote more of a text or of a thought.
  | { kind: 'text-added'; stepId: string; partId: string; text: string }
  // A text or a thought is whole.
  | { kind: 'text-ended'; stepId: string; partId: string; text: string; endedAt: string }
  | { kind: 'tool-call-changed'; stepId: string; toolCallId: string; changes: Partial<Pick<ToolCall, 'status' | 'input' | 'output'>> }
  | { kind: 'step-failed'; stepId: string; failure: string }
  // The user sent a message, which waits until the agent reads it or the user takes it back.
  | { kind: 'message-sent'; message: UserMessage }
  | { kind: 'message-read'; messageId: string }
  | { kind: 'message-taken-back'; messageId: string }
  | { kind: 'request-asked'; request: AgentRequest }
  // The user answered it, or the agent stopped meanwhile.
  | { kind: 'request-closed'; requestId: string }
  | { kind: 'work-changed'; isWorking: boolean };
