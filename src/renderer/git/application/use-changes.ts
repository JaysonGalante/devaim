import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import type { BranchChanges } from '#shared/contract';
import type { ReadFailure } from '../domain/changes.ts';
import { GIT_GATEWAY } from './ports.ts';
import { changesQuery } from './queries.ts';
import { type AskedFile, useAskedFile } from './use-asked-file.ts';
import { type ChangesChoice, useChangesChoice } from './use-changes-choice.ts';
import { type ChosenDiff, useChosenDiff } from './use-chosen-diff.ts';
import type { BranchesOfProject } from './use-project-branches.ts';
import { type ReviewComments, useReviewComments } from './use-review-comments.ts';
import { type ViewedFiles, useViewedFiles } from './use-viewed-files.ts';
import { type WaitedRead, useWaitedRead } from './use-waited-read.ts';

// How long after a read the changes are read again while the tab shows, as nothing tells what the agent changes.
const READ_INTERVAL_MS = 5000;
// How long after a pull request outside the project could not be read: it comes from GitHub.
const RETRY_INTERVAL_MS = 60_000;

export interface ChangesOfProject {
  // The changes, as last read. Undefined until read once for the branch.
  readonly changes: Readonly<Ref<BranchChanges | undefined>>;
  readonly changesFailure: Readonly<Ref<ReadFailure>>;
  readonly comments: ReviewComments;
  readonly choice: ChangesChoice;
  readonly askedFile: AskedFile;
  readonly diff: ChosenDiff['diff'];
  readonly diffFailure: ChosenDiff['failure'];
  readonly viewed: ViewedFiles;
  readonly isWaiting: WaitedRead['isWaiting'];
  readonly refresh: WaitedRead['refresh'];
}

// What changed in the branch that the user looks at, and the diff of one file. The changes are read again and again, but only while
// isShown() holds. The next read waits for the one that runs, however slow git is.
export function useChanges(
  projectId: string,
  { chosen, chosenKey, entries, place }: Pick<BranchesOfProject, 'chosen' | 'chosenKey' | 'entries' | 'place'>,
  isShown: () => boolean,
): ChangesOfProject {
  const git = inject(GIT_GATEWAY);
  if (!git) throw new Error('The git gateway is not provided: createRendererApp() provides it.');

  // Neither the changes nor a diff outlives its branch, its file or the tab: another one never shows them first. The branch of the
  // project can show what the header of the conversation last read, until this read ends.
  const changesRead = useQuery(
    computed(() => ({
      ...changesQuery(git, projectId, place.value ?? undefined),
      enabled: isShown() && place.value !== null,
      // The commits of a pull request outside the project stay the same: GitHub gives another last one once they change.
      refetchInterval: ({ state }: { state: { error: unknown } }) =>
        place.value?.outside ? state.error !== null && RETRY_INTERVAL_MS : READ_INTERVAL_MS,
      refetchIntervalInBackground: true,
      gcTime: 0,
      shallow: true,
    })),
  );
  // The changes stay while they are read again to be compared with another branch, such as once the pull request below is merged,
  // even when that fails: an editor stays open.
  const last = shallowRef<{ key: string; changes: BranchChanges }>();
  // Once the query follows the branch: before that, it still has the changes of the one before.
  watch(
    [changesRead.data, chosenKey],
    () => {
      if (changesRead.data.value) last.value = { key: chosenKey.value, changes: changesRead.data.value };
    },
    { flush: 'post' },
  );
  const lastChanges = computed(() => (last.value?.key === chosenKey.value ? last.value.changes : undefined));
  const changes = computed(() => changesRead.data.value ?? lastChanges.value);
  const comments = useReviewComments(projectId, { chosen, entries });
  watch(changesRead.data, (nextChanges) => {
    if (nextChanges?.committed) comments.follow(nextChanges.committed.commits);
  });
  const choice = useChangesChoice(projectId, changes, chosenKey, comments.comments);
  const askedFile = useAskedFile(
    { changes, readAt: changesRead.dataUpdatedAt, readAgain: () => void changesRead.refetch({ cancelRefetch: false }) },
    choice,
  );
  const { diff, liveDiff, failure: diffFailure, readAgain, sayFailureAgain: sayDiffFailureAgain } = useChosenDiff(projectId, choice, place);
  const viewed = useViewedFiles(projectId, chosen, choice.file, liveDiff);
  // The diff is read again after each read of the changes that works, never on its own: the file may be gone by then. A diff
  // read before Refresh may be older than the click, so Refresh starts another one.
  let isDiffOutdated = false;
  watch(changesRead.dataUpdatedAt, () => {
    if (isShown()) readAgain({ isFresh: isDiffOutdated });
    isDiffOutdated = false;
  });

  const { failure: changesFailure, isWaiting, refresh } = useWaitedRead({ ...changesRead, data: changes }, chosenKey);

  return {
    changes,
    changesFailure,
    comments,
    choice,
    askedFile,
    diff,
    diffFailure,
    viewed,
    isWaiting,
    refresh: () => {
      isDiffOutdated = true;
      sayDiffFailureAgain();
      return refresh();
    },
  };
}
