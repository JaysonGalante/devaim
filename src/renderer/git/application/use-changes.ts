import { useQuery } from '@tanstack/vue-query';
import { type Ref, type WritableComputedRef, computed, inject, shallowRef, watch } from 'vue';
import { PROJECT_GATEWAY, projectsQuery } from '#renderer/projects/index.ts';
import type { BranchChanges } from '#shared/contract';
import { type BranchOption, type ReadFailure, listBranchOptions } from '../domain/changes.ts';
import { GIT_GATEWAY } from './ports.ts';
import { changesQuery } from './queries.ts';
import { type ChangesChoice, useChangesChoice } from './use-changes-choice.ts';
import { type ChosenDiff, useChosenDiff } from './use-chosen-diff.ts';
import { useReadFailure } from './use-read-failure.ts';
import { type ReviewComments, useReviewComments } from './use-review-comments.ts';

// How long after a read the changes are read again while the tab shows, as nothing tells what the agent changes.
const READ_INTERVAL_MS = 5000;

export interface ChangesOfProject {
  readonly branches: Readonly<Ref<readonly BranchOption[]>>;
  // The worktree whose changes show: the one of the project, until the user picks another one of branches.
  readonly worktreePath: WritableComputedRef<string>;
  // The changes, as last read. Undefined until read once for the worktree.
  readonly changes: Readonly<Ref<BranchChanges | undefined>>;
  readonly changesFailure: Readonly<Ref<ReadFailure>>;
  // When the changes were last read, in milliseconds. 0 until read once for the worktree.
  readonly readAt: Readonly<Ref<number>>;
  readonly comments: ReviewComments;
  readonly choice: ChangesChoice;
  readonly diff: ChosenDiff['diff'];
  readonly diffFailure: ChosenDiff['failure'];
  // Whether the user waits for the changes: the first read, that of another branch, or Refresh. Not the reads between, nor
  // those that try a first read again.
  readonly isWaiting: Readonly<Ref<boolean>>;
  readonly refresh: () => Promise<void>;
}

// What changed in a worktree of a project, and the diff of one file. The changes are read again and again, but only while
// isShown() holds. The next read waits for the one that runs, however slow git is.
export function useChanges(projectId: string, isShown: () => boolean): ChangesOfProject {
  const git = inject(GIT_GATEWAY);
  const projects = inject(PROJECT_GATEWAY);
  if (!git || !projects) throw new Error('The git and projects gateways are not provided: createRendererApp() provides them.');
  const { data: allProjects } = useQuery(projectsQuery(projects));
  const project = computed(() => allProjects.value?.find((candidate) => candidate.id === projectId));
  const branches = computed(() => (project.value ? listBranchOptions(project.value) : []));

  const pickedWorktree = shallowRef<string | null>(null);
  const worktreePath = computed({
    get: () => pickedWorktree.value ?? project.value?.worktreePath ?? '',
    set: (nextWorktree) => {
      pickedWorktree.value = nextWorktree;
    },
  });
  watch(branches, (options) => {
    if (!options.some(({ value }) => value === pickedWorktree.value)) pickedWorktree.value = null;
  });

  // Neither the changes nor a diff outlives its worktree, its file or the tab: another one never shows them first.
  const changesRead = useQuery(
    computed(() => ({
      ...changesQuery(git, projectId, worktreePath.value),
      enabled: isShown() && project.value !== undefined,
      refetchInterval: READ_INTERVAL_MS,
      refetchIntervalInBackground: true,
      gcTime: 0,
      shallow: true,
    })),
  );
  const comments = useReviewComments(projectId, worktreePath);
  watch(changesRead.data, (nextChanges) => {
    if (nextChanges?.committed) comments.follow(nextChanges.committed.commits);
  });
  const choice = useChangesChoice(projectId, changesRead.data, worktreePath, comments.comments);
  const { diff, failure: diffFailure, readAgain, sayFailureAgain: sayDiffFailureAgain } = useChosenDiff(projectId, choice, worktreePath);
  // The diff is read again after each read of the changes that works, never on its own: the file may be gone by then. A diff
  // read before Refresh may be older than the click, so Refresh starts another one.
  let isDiffOutdated = false;
  watch(changesRead.dataUpdatedAt, () => {
    if (isShown()) readAgain({ isFresh: isDiffOutdated });
    isDiffOutdated = false;
  });

  // The worktree that Refresh reads: another one can show before that read ends.
  const refreshedWorktree = shallowRef<string | null>(null);
  const { failure: changesFailure, sayAgain: sayChangesFailureAgain } = useReadFailure(changesRead, worktreePath);
  const isFirstRead = computed(
    () => changesRead.isFetching.value && changesRead.data.value === undefined && changesFailure.value.error === null,
  );

  return {
    branches,
    worktreePath,
    changes: changesRead.data,
    changesFailure,
    readAt: changesRead.dataUpdatedAt,
    comments,
    choice,
    diff,
    diffFailure,
    isWaiting: computed(() => refreshedWorktree.value === worktreePath.value || isFirstRead.value),
    refresh: async () => {
      const refreshed = worktreePath.value;
      refreshedWorktree.value = refreshed;
      isDiffOutdated = true;
      sayChangesFailureAgain();
      sayDiffFailureAgain();
      await changesRead.refetch();
      if (refreshedWorktree.value === refreshed) refreshedWorktree.value = null;
    },
  };
}
