import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, watch } from 'vue';
import { type TimelineItem, buildTimeline } from '../domain/timeline.ts';
import { injectConversations } from './inject-conversations.ts';
import { subAgentQuery } from './queries.ts';

// How long after a read the work of a sub-agent is read again while it works. The main process tells who works, not what they do.
const READ_INTERVAL_MS = 1000;

export interface SubAgentWork {
  // From the oldest to the latest. Undefined until read once.
  readonly items: Readonly<Ref<readonly TimelineItem[] | undefined>>;
  // Why it could not be read. Null once it was.
  readonly error: Readonly<Ref<Error | null>>;
}

// The work of a sub-agent, read while the user looks at it.
export function useSubAgent(projectId: string, subAgentId: string, isWorking: () => boolean): SubAgentWork {
  const conversations = injectConversations();
  const { data, error, refetch } = useQuery(
    computed(() => ({
      ...subAgentQuery(conversations, projectId, subAgentId),
      refetchInterval: isWorking() ? READ_INTERVAL_MS : (false as const),
      refetchIntervalInBackground: true,
      gcTime: 0,
      shallow: true,
    })),
  );
  // Its answer comes after the last read.
  watch(isWorking, () => void refetch());
  return {
    items: computed<TimelineItem[] | undefined>((last) => data.value && buildTimeline(data.value, last)),
    error: computed(() => (data.value === undefined ? error.value : null)),
  };
}
