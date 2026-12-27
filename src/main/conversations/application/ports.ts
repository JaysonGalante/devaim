import type { Conversation, ConversationChange, PermissionAnswer, QuestionAnswers } from '#shared/contract';

// A program that runs the agents of the projects, such as OpenCode.
export interface AgentHarness {
  // Starts an agent on a session that exists.
  start(launch: AgentLaunch, handlers: AgentHandlers): Promise<RunningAgent>;
}

export interface AgentLaunch {
  directory: string;
  sessionId: string;
  configContent: string;
}

export interface AgentHandlers {
  onChange(change: ConversationChange): void;
  // The agent ended by itself, such as after a crash. close() does not call it.
  onEnd(): void;
}

export interface RunningAgent {
  // What the session holds when the agent starts.
  conversation: Conversation;
  // Resolves once the agent has the message, which it reads at its next step.
  send(text: string): Promise<void>;
  // Answers what the agent asks, or one of its sub-agents. It fails once the request is closed.
  answerPermission(requestId: string, answer: PermissionAnswer): Promise<void>;
  // Null when the user dismisses the questions, which stops the agent.
  answerQuestions(requestId: string, answers: QuestionAnswers | null): Promise<void>;
  // Ends the agent, and the programs that it left running.
  close(): Promise<void>;
}
