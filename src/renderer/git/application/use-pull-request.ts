import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject, watch } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import { PROJECT_GATEWAY, projectsQuery } from '#renderer/projects/index.ts';
import type { BranchChanges } from '#shared/contract';
import type { ReadFailure } from '../domain/changes.ts';
import { type PullRequestOffer, findPullRequestOffer } from '../domain/pull-requests.ts';
import { GIT_GATEWAY } from './ports.ts';
import { pullRequestsQuery } from './queries.ts';
import { type WaitedRead, useWaitedRead } from './use-waited-read.ts';

// How long after a read GitHub is read again while the tab shows, as nothing tells what changes there.
const READ_INTERVAL_MS = 60_000;

export interface PullRequestOfBranch extends WaitedRead {
  // What to show of the pull request. Null when there is nothing. While it is first read, the bar keeps its room: nothing
  // moves under the pointer of the user once it is there.
  readonly offer: Readonly<Ref<PullRequestOffer | null>>;
  // When GitHub was last read, in milliseconds. 0 until read once for the branch.
  readonly readAt: Readonly<Ref<number>>;
  readonly open: (url: string) => void;
}

// The pull request of the branch of a worktree, on GitHub. It is read while isShown() holds: as the tab shows, every minute,
// and when the branch gets a commit, as a push often follows.
export function usePullRequest(
  projectId: string,
  {
    worktreePath,
    changes,
    changesFailure,
  }: {
    worktreePath: Readonly<Ref<string>>;
    changes: Readonly<Ref<BranchChanges | undefined>>;
    changesFailure: Readonly<Ref<ReadFailure>>;
  },
  isShown: () => boolean,
): PullRequestOfBranch {
  const git = inject(GIT_GATEWAY);
  const projects = inject(PROJECT_GATEWAY);
  const desktop = inject(DESKTOP_GATEWAY);
  if (!git || !projects || !desktop)
    throw new Error('The gateways of the pull request are not provided: createRendererApp() provides them.');
  const { data: allProjects } = useQuery(projectsQuery(projects));
  const project = computed(() => allProjects.value?.find((candidate) => candidate.id === projectId));
  const read = useQuery(
    computed(() => ({
      ...pullRequestsQuery(git, projectId, worktreePath.value),
      enabled: isShown() && project.value !== undefined,
      refetchInterval: READ_INTERVAL_MS,
      refetchIntervalInBackground: true,
    })),
  );

  // Null while the commits of the branch are not known.
  const newestCommit = computed(() => (changes.value?.committed ? (changes.value.committed.commits.at(-1)?.hash ?? '') : null));
  watch(newestCommit, (next, previous) => {
    if (next !== null && previous !== null && isShown()) void read.refetch();
  });

  const waitedRead = useWaitedRead(read, worktreePath);
  const offer = computed((): PullRequestOffer | null => {
    if (!project.value || read.data.value === null) return null;
    if (read.data.value === undefined) return waitedRead.failure.value.error === null ? { kind: 'reading' } : null;
    const known = findPullRequestOffer(read.data.value, changes.value, project.value.type);
    const isWaitingForChanges = changes.value === undefined && changesFailure.value.error === null;
    return known ?? (isWaitingForChanges ? { kind: 'reading' } : null);
  });

  return {
    ...waitedRead,
    offer,
    readAt: read.dataUpdatedAt,
    open: (url) => {
      void desktop.openExternal(url);
    },
  };
}
