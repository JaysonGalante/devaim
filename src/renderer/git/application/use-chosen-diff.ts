import { useQuery, useQueryClient } from '@tanstack/vue-query';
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
): ChosenDiff {
  const git = inject(GIT_GATEWAY);
  if (!git) throw new Error('The git gateway is not provided: createRendererApp() provides it.');
  const cache = useQueryClient();
  const query = computed(() => diffQuery(git, projectId, file.value ?? NO_FILE, place.value ?? undefined));
  const { data, error, isFetching, isSuccess, refetch } = useQuery(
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
      if (data.value !== undefined && fileKey.value !== null) last.value = { fileKey: fileKey.value, diff: data.value };
    },
    { flush: 'post' },
  );
  const lastDiff = computed(() => (last.value?.fileKey === fileKey.value ? last.value.diff : undefined));
  const { failure, sayAgain } = useReadFailure({ error, isFetching }, fileKey);

  return {
    diff: computed(() => (file.value ? (data.value ?? lastDiff.value) : undefined)),
    liveDiff: computed(() =>
      file.value && place.value && isSuccess.value && cache.getQueryData(query.value.queryKey) === data.value ? data.value : undefined,
    ),
    failure,
    readAgain: ({ isFresh }) => {
      if (!file.value) return;
      // A commit never changes: its diff is read again only when it could not be.
      const isFinal = file.value.scope.kind === 'commit' && data.value !== undefined;
      if (!isFinal) void refetch({ cancelRefetch: isFresh });
    },
    sayFailureAgain: sayAgain,
  };
}
