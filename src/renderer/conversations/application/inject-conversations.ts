import { inject } from 'vue';
import { CONVERSATION_GATEWAY, type ConversationGateway } from './ports.ts';

export function injectConversations(): ConversationGateway {
  const conversations = inject(CONVERSATION_GATEWAY);
  if (!conversations) throw new Error('The conversations gateway is not provided: createRendererApp() provides it.');
  return conversations;
}
