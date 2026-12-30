import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject, watch } from 'vue';
import { type ChangesSummary, summarizeChanges } from '../domain/changes-views.ts';
import { GIT_GATEWAY } from './ports.ts';
import { changesQuery } from './queries.ts';

const READ_INTERVAL_MS = 5000;

// How much the branch of a project changes, for a screen that only tells it. Null until it is read. It is read as the screen shows,
// again and again while the agent works, and once more as it rests: nothing tells what the agent changes.
export function useChangesSummary(
  projectId: string,
  { isShown, isWorking }: { isShown: () => boolean; isWorking: () => boolean },
): Readonly<Ref<ChangesSummary | null>> {
  const git = inject(GIT_GATEWAY);
  if (!git) throw new Error('The git gateway is not provided: createRendererApp() provides it.');
  const { data, refetch } = useQuery(
    computed(() => ({ ...changesQuery(git, projectId), enabled: isShown(), refetchInterval: isWorking() && READ_INTERVAL_MS })),
  );
  watch(isWorking, (isNow) => {
    if (!isNow && isShown()) void refetch();
  });
  return computed(() => (data.value ? summarizeChanges(data.value) : null));
}
