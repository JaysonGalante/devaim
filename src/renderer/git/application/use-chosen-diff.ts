import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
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
  readonly diff: Readonly<Ref<string | undefined>>;
  readonly failure: Readonly<Ref<ReadFailure>>;
  // Reads the diff again once the files were. isFresh starts another read, rather than wait for the one that runs.
  readonly readAgain: (options: { isFresh: boolean }) => void;
  readonly sayFailureAgain: () => void;
}

// The diff of the file that the user chose in a worktree.
export function useChosenDiff(
  projectId: string,
  { file, place }: Pick<ChangesChoice, 'file' | 'place'>,
  worktreePath: Readonly<Ref<string>>,
): ChosenDiff {
  const git = inject(GIT_GATEWAY);
  if (!git) throw new Error('The git gateway is not provided: createRendererApp() provides it.');
  const { data, error, isFetching, refetch } = useQuery(
    computed(() => ({
      ...diffQuery(git, projectId, file.value ?? NO_FILE, worktreePath.value),
      enabled: file.value !== undefined,
      gcTime: 0,
    })),
  );
  // Where the user is, and the file there, until it leaves the list. The diff and why it fails belong to them, so they stay
  // while the change of the file becomes another one, such as once the agent stages or commits it.
  const shown = computed(() => (file.value ? `${String(place.value)} ${file.value.file.path}` : null));
  const last = shallowRef<{ shown: string; diff: string }>();
  // Once the query follows the file: before that, it still has the diff of the one before.
  watch(
    [data, shown],
    () => {
      if (data.value !== undefined && shown.value !== null) last.value = { shown: shown.value, diff: data.value };
    },
    { flush: 'post' },
  );
  const lastDiff = computed(() => (last.value?.shown === shown.value ? last.value.diff : undefined));
  const { failure, sayAgain } = useReadFailure({ error, isFetching }, shown);

  return {
    diff: computed(() => (file.value ? (data.value ?? lastDiff.value) : undefined)),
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
