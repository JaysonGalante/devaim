import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const CONVERSATION_METHODS = [
  'openConversation',
  'restartAgent',
  'startNewConversation',
  'startOnBrief',
  'retryQuickPromptHandoff',
  'sendMessage',
  'approveFeaturePlan',
  'switchAgent',
  'findProjectFiles',
  'findProjectMedia',
  'readSubAgent',
  'takeBackMessage',
  'stopAgent',
  'answerPermission',
  'answerQuestions',
  'onConversationChanged',
  'onConversationEnded',
] as const;

export type ConversationGateway = Pick<DevaimApi, (typeof CONVERSATION_METHODS)[number]>;

// Which projects have the header of their Agent tab on one line, on this computer.
export interface RunHeaderStore {
  readIsMinimized(projectId: string): boolean;
  writeIsMinimized(projectId: string, isMinimized: boolean): void;
  forgetProject(projectId: string): void;
}

export const RUN_HEADER_STORE: InjectionKey<RunHeaderStore> = Symbol('RunHeaderStore');

export const CONVERSATION_GATEWAY: InjectionKey<ConversationGateway> = Symbol('ConversationGateway');
