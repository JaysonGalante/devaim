import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const CONVERSATION_METHODS = [
  'openConversation',
  'restartAgent',
  'startNewConversation',
  'startOnBrief',
  'sendMessage',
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

export const CONVERSATION_GATEWAY: InjectionKey<ConversationGateway> = Symbol('ConversationGateway');
