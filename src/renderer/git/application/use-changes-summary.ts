import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import type { Project } from '#shared/contract';
import { type ChangesSummary, summarizeChanges } from '../domain/changes-views.ts';
import { findOwnChangesPlace } from '../domain/project-branches.ts';
import { GIT_GATEWAY } from './ports.ts';
import { branchesQuery, changesQuery, pullRequestsQuery, repositoryPullRequestsQuery } from './queries.ts';

const READ_INTERVAL_MS = 5000;

// How much the branch of a project changes, for a screen that only tells it, from the same reads as the Changes tab. Null until it is
// read. It is read as the screen shows, again and again while the agent works, and once more as it rests: nothing tells what the agent
// changes.
export function useChangesSummary(
  getProject: () => Project,
  { isShown, isWorking }: { isShown: () => boolean; isWorking: () => boolean },
): Readonly<Ref<ChangesSummary | null>> {
  const git = inject(GIT_GATEWAY);
  if (!git) throw new Error('The git gateway is not provided: createRendererApp() provides it.');
  const { id: projectId } = getProject();
  const { data: branches, error: branchesError } = useQuery(computed(() => ({ ...branchesQuery(git, projectId), enabled: isShown() })));
  // As the Changes tab last read them, or else the Overview, for every project: this screen asks nothing of GitHub.
  const { data: ofProject } = useQuery({ ...pullRequestsQuery(git, projectId), enabled: false });
  const repositoryId = computed(() => {
    const { worktreePath, repositoryId: firstRepository } = getProject();
    return branches.value?.find((branch) => branch.worktreePath === worktreePath)?.repositoryId ?? firstRepository ?? '';
  });
  const { data: ofRepository } = useQuery(computed(() => ({ ...repositoryPullRequestsQuery(git, repositoryId.value), enabled: false })));
  const place = computed(() => {
    const pullRequests = ofProject.value ?? (ofRepository.value ? [ofRepository.value] : undefined);
    const isGitRead = branches.value !== undefined || branchesError.value !== null;
    return findOwnChangesPlace({ project: getProject(), branches: branches.value, pullRequests }, isGitRead);
  });
  const { data: changes, refetch } = useQuery(
    computed(() => ({
      ...changesQuery(git, projectId, place.value ?? undefined),
      enabled: isShown() && place.value !== null,
      refetchInterval: isWorking() && READ_INTERVAL_MS,
      gcTime: 0,
      shallow: true,
    })),
  );
  watch(isWorking, (isNow) => {
    if (!isNow && isShown() && place.value) void refetch();
  });
  // The last ones stay while they are read against another branch.
  const summary = shallowRef<ChangesSummary | null>(null);
  watch(
    changes,
    (next) => {
      if (next) summary.value = summarizeChanges(next);
    },
    { immediate: true },
  );
  return summary;
}
