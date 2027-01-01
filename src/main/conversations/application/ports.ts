import type { SessionModel } from '#main/agents/domain/session-model.ts';
import type {
  Conversation,
  ConversationChange,
  ConversationEntry,
  EndedTurn,
  FoundFile,
  NumberedChange,
  PermissionAnswer,
  PlanResultReference,
  ProjectMedia,
  QuestionAnswers,
} from '#shared/contract';
import type { Text } from '#shared/i18n/text.ts';
import type { AgentCommand, AgentMessage } from '../domain/agent-message.ts';

// A program that runs the agents of the projects, such as OpenCode.
export interface AgentHarness {
  // Starts an agent on a session that exists.
  start(launch: AgentLaunch, handlers: AgentHandlers): Promise<RunningAgent>;
}

export interface AgentLaunch {
  directory: string;
  sessionId: string;
  configContent: string;
  selectModel?: SessionModel | 'default';
  // An earlier server owned these queued results. Take them back before the new server accepts input.
  queuedPlanResults?: readonly PlanResultReference[];
}

export interface AgentHandlers {
  onChange(change: ConversationChange): void;
  onPlanResult?(result: PlanResultReference, isQueued: boolean): void;
  // The agent goes on in another folder, such as another worktree.
  onMove(directory: string): void;
  // The agent ended by itself, such as after a crash. close() does not call it.
  onEnd(): void;
}

export interface RunningAgent {
  // What the session holds when the agent starts.
  conversation: Conversation;
  // Resolves once the agent has the message, which it reads at its next step. The agent works from the moment devaim has checked the
  // files of the message. beforeSend records a request after those checks and before handing it to the agent.
  send(message: AgentMessage, beforeSend?: () => void): Promise<void>;
  runCommand(command: AgentCommand): Promise<void>;
  // From the next step on. The agent is one of the choices of the conversation: an unknown one breaks each run.
  switchAgent(agentId: string): Promise<void>;
  // The files and the folders of the project that match, the best ones first.
  findFiles(query: string): Promise<FoundFile[]>;
  // The content of a picture, a video or a sound of the conversation. Null when the conversation does not hold it.
  readMedia(mediaId: string): Promise<MediaContent | null>;
  // What a sub-agent was asked, said and did so far. It fails for a session of another agent.
  readSubAgent(subAgentId: string): Promise<ConversationEntry[]>;
  // From the next step on. The model is one of the provider that the config of the agent allows.
  switchModel(model: SessionModel): Promise<void>;
  // Takes back a message that the agent has not read.
  takeBack(messageId: string): Promise<void>;
  // Drops a queued implementation. False if its message was already delivered.
  cancelImplementation(implementationId: string): Promise<boolean>;
  // Resolves once the agent and its sub-agents have stopped. The messages that wait stay. What starts meanwhile stops too.
  stop(): Promise<void>;
  // Answers what the agent asks, or one of its sub-agents. It fails once the request is closed. An agent that stops on a denial
  // still reads the messages that wait.
  answerPermission(requestId: string, answer: PermissionAnswer): Promise<void>;
  // Null when the user dismisses the questions, which stops the agent.
  answerQuestions(requestId: string, answers: QuestionAnswers | null): Promise<void>;
  // Ends the agent, and the programs that it left running.
  close(): Promise<void>;
}

export interface MediaContent {
  mimeType: string;
  content: Buffer;
}

// The pictures, the videos and the sounds of the folder of a project.
export interface ProjectMediaFiles {
  // Finds one by the name that the agent gives it: a path from the folder, or a whole one. Null for what is not there, and for what a
  // link leads to out of the folder.
  find(folderPath: string, name: string): Promise<FoundProjectMedia | null>;
}

export interface FoundProjectMedia {
  media: ProjectMedia;
  mimeType: string;
  filePath: string;
  size: number;
}

// Hears what happens in the conversations.
export interface ConversationListener {
  onChange(projectId: string, change: NumberedChange): void;
  // The agent began to work, to wait for the user or to rest.
  onActivityChange(projectId: string): void;
  // The agent ended its turn. The reason is the one of a turn that failed.
  onTurnEnd(projectId: string, turn: EndedTurn, reason: Text | string): void;
  // The agent goes on in another folder.
  onMove(projectId: string, directory: string): void;
  // The conversation closed: its agent ended by itself, or devaim ended it. The next opening starts the agent again.
  onEnd(projectId: string): void;
}
