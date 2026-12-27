import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import { GIT_GATEWAY } from './ports.ts';
import { uncommittedCountsQuery } from './queries.ts';

const NO_COUNT: Readonly<Record<string, number>> = {};

// How many files are not committed yet in each worktree of a project, by its path. They are read each time isWanted() starts to hold.
export function useUncommittedCounts(projectId: string, isWanted: () => boolean): Readonly<Ref<Readonly<Record<string, number>>>> {
  const git = inject(GIT_GATEWAY);
  if (!git) throw new Error('The git gateway is not provided: createRendererApp() provides it.');
  const { data } = useQuery(computed(() => ({ ...uncommittedCountsQuery(git, projectId), enabled: isWanted() })));
  return computed(() => data.value ?? NO_COUNT);
}
