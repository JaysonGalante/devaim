import { hashKey, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import type { ChangesPlace, DiffOfFile } from '#shared/contract';
import type { ReadFailure } from '../domain/changes.ts';
import type { FileChoice } from '../domain/changes-views.ts';
import { GIT_GATEWAY } from './ports.ts';
import { diffQuery } from './queries.ts';
import type { ChangesChoice } from './use-changes-choice.ts';
import { useReadFailure } from './use-read-failure.ts';

// Stands for the file of the diff while none is chosen: it is never read.
const NO_FILE: FileChoice = { file: { path: '', status: '', isUntracked: false }, scope: { kind: 'uncommitted' } };

export interface ChosenDiff {
  // The diff of the chosen file, as last read. Undefined until read once for that file.
  readonly diff: Readonly<Ref<DiffOfFile | undefined>>;
  // A diff read for the exact query key, not the previous patch kept on screen during an edit or move.
  readonly liveDiff: Readonly<Ref<DiffOfFile | undefined>>;
  readonly liveFailure: Readonly<Ref<boolean>>;
  readonly isReading: () => boolean;
  readonly failure: Readonly<Ref<ReadFailure>>;
  // Reads the diff again once the files were. isFresh starts another read, rather than wait for the one that runs.
  readonly readAgain: (options: { isFresh: boolean }) => void;
  readonly sayFailureAgain: () => void;
}

// The diff of the file that the user chose in a worktree.
export function useChosenDiff(
  projectId: string,
  { file, fileKey }: Pick<ChangesChoice, 'file' | 'fileKey'>,
  place: Readonly<Ref<ChangesPlace | null>>,
  branch: Readonly<Ref<string | undefined>>,
  readAfter: Readonly<Ref<number>>,
): ChosenDiff {
  const git = inject(GIT_GATEWAY);
  if (!git) throw new Error('The git gateway is not provided: createRendererApp() provides it.');
  const cache = useQueryClient();
  const query = computed(() => diffQuery(git, projectId, file.value ?? NO_FILE, place.value ?? undefined, branch.value));
  const isReading = () => cache.getQueryState(query.value.queryKey)?.fetchStatus === 'fetching';
  const { data, error, isError, isFetching, isSuccess, refetch } = useQuery(
    computed(() => ({
      ...query.value,
      enabled: file.value !== undefined && place.value !== null,
      gcTime: 0,
      shallow: true,
    })),
  );
  // The diff and why it fails stay with the file that shows while its change becomes another one, such as once the agent
  // stages, commits or renames it.
  const last = shallowRef<{ fileKey: string; diff: DiffOfFile }>();
  // Once the query follows the file: before that, it still has the diff of the one before.
  watch(
    [data, fileKey],
    () => {
      if (data.value !== undefined && fileKey.value !== null) last.value = { fileKey: fileKey.value, diff: data.value.diff };
    },
    { flush: 'post' },
  );
  const lastDiff = computed(() => (last.value?.fileKey === fileKey.value ? last.value.diff : undefined));
  const { failure, sayAgain } = useReadFailure({ error, isFetching }, fileKey);

  return {
    diff: computed(() => (file.value ? (data.value?.diff ?? lastDiff.value) : undefined)),
    liveDiff: computed(() => {
      const read = data.value;
      if (!file.value || !place.value || !read || isFetching.value || !isSuccess.value) return undefined;
      if (cache.getQueryData(query.value.queryKey) !== read) return undefined;
      // The old patch may still show while a review waits to start its replacement read.
      if (file.value.scope.kind !== 'commit' && read.startedAt < readAfter.value) return undefined;
      return read.diff;
    }),
    liveFailure: computed(
      () =>
        file.value !== undefined &&
        place.value !== null &&
        !isFetching.value &&
        isError.value &&
        cache.getQueryState(query.value.queryKey)?.error === error.value,
    ),
    isReading,
    failure,
    readAgain: ({ isFresh }) => {
      if (!file.value || !place.value) return;
      // A commit never changes: its diff is read again only when it could not be.
      const isFinal = file.value.scope.kind === 'commit' && data.value !== undefined;
      if (isFinal) return;
      if (!isFresh || !isReading()) {
        void refetch({ cancelRefetch: false });
        return;
      }
      // A manual refresh must also replace an older first read, which refetch alone would join.
      const { queryKey } = query.value;
      void cache.cancelQueries({ queryKey, exact: true }).then(() => {
        if (place.value && hashKey(query.value.queryKey) === hashKey(queryKey)) void refetch({ cancelRefetch: false });
      });
    },
    sayFailureAgain: sayAgain,
  };
}
