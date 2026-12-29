import { queryOptions } from '@tanstack/vue-query';
import type { ConversationGateway } from './ports.ts';

// What a sub-agent of the project was asked, said and did so far.
export function subAgentQuery(conversations: ConversationGateway, projectId: string, subAgentId: string) {
  return queryOptions({
    queryKey: ['conversations', 'sub-agent', projectId, subAgentId] as const,
    queryFn: () => conversations.readSubAgent(projectId, subAgentId),
  });
}
