import { type DevaimApi, pickDevaimMethods } from '#shared/contract';
import { CONVERSATION_METHODS, type ConversationGateway } from '../application/ports.ts';

export function createConversationGateway(devaim: DevaimApi = window.devaim): ConversationGateway {
  return pickDevaimMethods(devaim, CONVERSATION_METHODS);
}
