import { useQuery } from '@tanstack/vue-query';
import { type Ref, type WritableComputedRef, computed, inject, shallowRef, watch } from 'vue';
import { PROJECT_GATEWAY, projectsQuery } from '#renderer/projects/index.ts';
import { isSame } from '#renderer/shared/cache/index.ts';
import type { ChangedFile, DiffScope } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { type BranchOption, type ReadFailure, findChosenFile, listBranchOptions } from '../domain/changes.ts';
import { GIT_GATEWAY } from './ports.ts';
import { changesQuery, diffQuery } from './queries.ts';

// How long after a read the files are read again while the tab shows, as nothing tells what the agent changes.
const READ_INTERVAL_MS = 5000;
// Stands for the file of the diff while the user chose none: it is never read.
const NO_FILE: ChangedFile = { path: '', status: '', isUntracked: false };
const UNCOMMITTED: DiffScope = { kind: 'uncommitted' };

export interface ChangesOfProject {
  readonly branches: Readonly<Ref<readonly BranchOption[]>>;
  // The worktree whose files show: the one of the project, until the user picks another one of branches.
  readonly worktreePath: WritableComputedRef<string>;
  // The files, as last read. Undefined until read once for the worktree.
  readonly files: Readonly<Ref<readonly ChangedFile[] | undefined>>;
  readonly filesFailure: Readonly<Ref<ReadFailure>>;
  // When the files were last read, in milliseconds. 0 until read once for the worktree.
  readonly readAt: Readonly<Ref<number>>;
  // The file the user chose, while it is among the files.
  readonly chosenFile: Readonly<Ref<ChangedFile | undefined>>;
  readonly chooseFile: (file: ChangedFile) => void;
  // The diff of the chosen file, as last read. Undefined until read once for that file.
  readonly diff: Readonly<Ref<string | undefined>>;
  readonly diffFailure: Readonly<Ref<ReadFailure>>;
  // Whether the user waits for the files: the first read, that of another branch, or Refresh. Not the reads between, nor
  // those that try a first read again.
  readonly isWaiting: Readonly<Ref<boolean>>;
  readonly refresh: () => Promise<void>;
}

// The files changed and not committed yet in a worktree of a project, and the diff of one of them. They are read again and
// again, but only while isShown() holds. The next read waits for the one that runs, however slow git is.
export function useChanges(projectId: string, isShown: () => boolean): ChangesOfProject {
  const git = inject(GIT_GATEWAY);
  const projects = inject(PROJECT_GATEWAY);
  if (!git || !projects) throw new Error('The git and projects gateways are not provided: createRendererApp() provides them.');
  const { data: allProjects } = useQuery(projectsQuery(projects));
  const project = computed(() => allProjects.value?.find((candidate) => candidate.id === projectId));
  const branches = computed(() => (project.value ? listBranchOptions(project.value) : []));

  const pickedWorktree = shallowRef<string | null>(null);
  const chosen = shallowRef<ChangedFile | null>(null);
  const worktreePath = computed({
    get: () => pickedWorktree.value ?? project.value?.worktreePath ?? '',
    set: (nextWorktree) => {
      pickedWorktree.value = nextWorktree;
    },
  });
  watch(branches, (options) => {
    if (!options.some(({ value }) => value === pickedWorktree.value)) pickedWorktree.value = null;
  });
  watch(worktreePath, () => {
    chosen.value = null;
  });

  // Neither the files nor a diff outlives its worktree, its file or the tab: another one never shows them first.
  const filesRead = useQuery(
    computed(() => ({
      ...changesQuery(git, projectId, worktreePath.value),
      enabled: isShown() && project.value !== undefined,
      refetchInterval: READ_INTERVAL_MS,
      refetchIntervalInBackground: true,
      gcTime: 0,
      shallow: true,
    })),
  );
  const files = computed(() => filesRead.data.value?.uncommitted);
  const chosenFile = computed(() => (chosen.value ? findChosenFile(files.value ?? [], chosen.value) : undefined));
  // What the user looks at: a choice, until its file leaves the list. The diff and why it fails belong to it, so they stay
  // while the change of the file becomes another one, such as once the agent stages it.
  const shownChoice = computed(() => (chosenFile.value ? chosen.value : null));
  const diffRead = useQuery(
    computed(() => ({
      ...diffQuery(git, projectId, { file: chosenFile.value ?? NO_FILE, scope: UNCOMMITTED }, worktreePath.value),
      enabled: chosenFile.value !== undefined,
      gcTime: 0,
    })),
  );
  const lastDiff = shallowRef<string>();
  watch(shownChoice, () => {
    lastDiff.value = undefined;
  });
  watch(diffRead.data, (diff) => {
    if (diff !== undefined) lastDiff.value = diff;
  });
  // The diff is read again after each read of the files that works, never on its own: the file may be gone by then. A diff
  // read before Refresh may be older than the click, so Refresh starts another one.
  let isDiffOutdated = false;
  watch(filesRead.dataUpdatedAt, () => {
    if (isShown() && chosenFile.value) void diffRead.refetch({ cancelRefetch: isDiffOutdated });
    isDiffOutdated = false;
  });

  // The worktree that Refresh reads: another one can show before that read ends.
  const refreshedWorktree = shallowRef<string | null>(null);
  const { failure: filesFailure, sayAgain: sayFilesFailureAgain } = useReadFailure(filesRead, worktreePath);
  const { failure: diffFailure, sayAgain: sayDiffFailureAgain } = useReadFailure(diffRead, shownChoice);
  const isFirstRead = computed(() => filesRead.isFetching.value && filesRead.data.value === undefined && filesFailure.value.error === null);

  return {
    branches,
    worktreePath,
    files,
    filesFailure,
    readAt: filesRead.dataUpdatedAt,
    chosenFile,
    chooseFile: (file) => {
      if (file !== chosenFile.value) chosen.value = file;
    },
    diff: computed(() => (shownChoice.value ? (diffRead.data.value ?? lastDiff.value) : undefined)),
    diffFailure,
    isWaiting: computed(() => refreshedWorktree.value === worktreePath.value || isFirstRead.value),
    refresh: async () => {
      const refreshed = worktreePath.value;
      refreshedWorktree.value = refreshed;
      isDiffOutdated = true;
      sayFilesFailureAgain();
      sayDiffFailureAgain();
      await filesRead.refetch();
      if (refreshedWorktree.value === refreshed) refreshedWorktree.value = null;
    },
  };
}

// Follows why the reads of a query fail. readKey tells what is read: the reason goes away with it. sayAgain() has the next
// failure said even when its reason is the last one.
function useReadFailure(
  { error, isFetching }: { error: Readonly<Ref<unknown>>; isFetching: Readonly<Ref<boolean>> },
  readKey: Readonly<Ref<unknown>>,
): { failure: Readonly<Ref<ReadFailure>>; sayAgain: () => void } {
  const failure = shallowRef<ReadFailure>({ error: null, count: 0 });
  let isSaidAgain = false;

  function show(nextError: unknown): void {
    const isSameReason = isSame(describeReason(nextError), describeReason(failure.value.error));
    if (isSameReason && !(isSaidAgain && nextError !== null)) return;
    failure.value = { error: nextError, count: failure.value.count + (nextError === null ? 0 : 1) };
  }

  watch(readKey, () => {
    show(null);
  });
  // A read that never worked loses its error as it runs again: the reason stays until this one ends.
  watch([error, isFetching], () => {
    if (isFetching.value) return;
    show(error.value);
    isSaidAgain = false;
  });
  return {
    failure,
    sayAgain: () => {
      isSaidAgain = true;
    },
  };
}

function describeReason(error: unknown): unknown {
  return error === null ? null : describeError(error);
}
