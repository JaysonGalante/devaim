import type { LineCount } from './git.ts';

// The conversation of a project with its agent, in the words of devaim. No type of the program that runs the agent is here,
// such as OpenCode, so that another program can hold the same conversation.
export interface Conversation {
  // From the oldest to the latest.
  entries: ConversationEntry[];
  // What the user sent and the agent has not read yet, in the same order.
  waitingMessages: UserMessage[];
  implementations?: Record<string, ImplementationState>;
  // What the agent asks the user, or one of its sub-agents, in the same order. Each one stops until the user answers.
  requests: AgentRequest[];
  // Whether the agent works, or one of its sub-agents.
  isWorking: boolean;
  // The last work of the agent since it started, with the time that it waited for the user. Null until it works.
  lastRun: AgentRun | null;
  // The sub-agents that work now. The agent can go on, or wait for them.
  workingSubAgentIds: string[];
  // The steps of the work, as the agent last gave them. Empty until it gives some.
  todoList: TodoItem[];
  usage: ConversationUsage;
  // The agent of the config that reads the next message, such as "build" or "plan".
  agentId: string;
  choices: MessageChoices;
}

// From the message that starts the agent to its rest.
export interface AgentRun {
  startedAt: string;
  // Null while the agent works.
  endedAt: string | null;
  // The last entry of the conversation as the work began. Null for none.
  entryBefore: string | null;
}

export interface ConversationUsage {
  // The tokens that the model holds since its last answer. Null before the first one, just after a summary, and when nothing counts them.
  contextTokens: number | null;
  // The most that it can hold. Null when nothing says it.
  contextLimit: number | null;
  // In US dollars, with the sub-agents. 0 when each token is not paid for, as with a free model or a Claude plan.
  cost: number;
}

// A step of the work, as the agent planned it. An AgentStep is something else: one answer of the model.
export interface TodoItem {
  title: string;
  status: 'pending' | 'active' | 'done';
}

// What the user can choose for a message in this project. OpenCode finds it in the config of the user and of the repository.
export interface MessageChoices {
  // The agents that talk with the user, without those that only another agent asks.
  agents: AgentChoice[];
  commands: CommandChoice[];
}

export interface AgentChoice {
  id: string;
  name: string;
  description: string;
}

// What a message can start with, after a "/".
export interface CommandChoice {
  // A command gives the agent a text that is ready, and a skill its instructions.
  kind: 'command' | 'skill';
  name: string;
  description: string;
}

// What the user sends. The text names the files of the project, such as "@src/count.ts", and each one also comes in the files.
export interface MessageDraft {
  text: string;
  files: DraftFile[];
}

export type DraftFile =
  // Its path starts from the folder of the project.
  | { kind: 'project-file'; path: string }
  // A file from outside the project, or a picture that the user pasted. Its content is in base64.
  | { kind: 'upload'; name: string; content: string };

// A file of the project that matches what the user types. Its path starts from the folder of the project.
export interface FoundFile {
  kind: 'file' | 'folder';
  path: string;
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
  // What the user wrote, without what devaim added for the agent.
  text: string;
  // What came with the message, but for the files that the text names, unless the window can show them.
  attachments: MessageAttachment[];
  // What the user asked with a button of devaim, which wrote the text for the agent. Null for their own words.
  request: DevaimRequest | null;
}

export type DevaimRequestKind = 'start' | 'fix' | 'comments' | 'pull-request' | 'another-pull-request' | 'implement-plan' | 'quick-prompt';

export type DevaimRequest =
  | {
      kind: Exclude<DevaimRequestKind, 'implement-plan'>;
      // What it is about, such as the title of a fix. Null when the kind says it all.
      subject: string | null;
    }
  | { kind: 'implement-plan'; subject: null; implementationId: string };

export type MessageAttachment = { kind: 'file'; name: string } | ConversationMedia;

// What the window shows or plays.
export type MediaKind = 'image' | 'video' | 'audio';

// A picture, a video or a sound that the conversation holds. The window gets no content, which can be long: it loads it from the
// address of its id, as it shows it.
export interface ConversationMedia {
  kind: MediaKind;
  id: string;
  // Null when nothing names it, such as the screenshot of a connector.
  name: string | null;
}

// One of the folder of the project. Its path starts from there.
export interface ProjectMedia {
  kind: MediaKind;
  path: string;
  // Another number once the file changed.
  version: number;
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
  // The pictures, the videos and the sounds that it gave, such as a screenshot.
  media: ConversationMedia[];
  // The files that it changed. Empty until it is done, and for a tool that changes none.
  edits: FileEdit[];
  // The sub-agent that it gave some work to, once it has started. Its conversation is apart: readSubAgent() gives it.
  subAgentId: string | null;
}

// What a tool changed in one file.
export interface FileEdit {
  // The agent can write a whole file over another one. Nothing then tells what changed: the diff has all its lines, as lines that stay.
  kind: 'added' | 'changed' | 'deleted' | 'overwritten';
  // The whole path, as the agent can work in several folders.
  path: string;
  // The hunks of the diff, as git writes them. Empty when no line changed.
  diff: string;
  lines: LineCount;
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

// The execution of a delivered request. A successful turn need not complete the entire plan.
export type ImplementationState = 'delivered' | 'started' | 'finished' | 'interrupted';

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
  | {
      kind: 'tool-call-changed';
      stepId: string;
      toolCallId: string;
      changes: Partial<Pick<ToolCall, 'status' | 'input' | 'output' | 'media' | 'edits' | 'subAgentId'>>;
    }
  | { kind: 'step-failed'; stepId: string; failure: string }
  | { kind: 'implementation-changed'; implementationId: string; state: ImplementationState }
  // The user sent a message, which waits until the agent reads it or the user takes it back.
  | { kind: 'message-sent'; message: UserMessage }
  | { kind: 'message-read'; messageId: string }
  | { kind: 'message-taken-back'; messageId: string }
  | { kind: 'request-asked'; request: AgentRequest }
  // The user answered it, or the agent stopped meanwhile.
  | { kind: 'request-closed'; requestId: string }
  | { kind: 'work-changed'; isWorking: boolean; at: string }
  | { kind: 'sub-agents-changed'; workingSubAgentIds: string[] }
  | { kind: 'todo-list-changed'; todoList: TodoItem[] }
  | { kind: 'usage-changed'; usage: ConversationUsage }
  // The user chose another agent of the config, or a command did.
  | { kind: 'agent-switched'; agentId: string }
  | { kind: 'choices-changed'; choices: MessageChoices };
