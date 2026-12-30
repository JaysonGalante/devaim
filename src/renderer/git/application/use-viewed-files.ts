import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import type { DiffOfFile } from '#shared/contract';
import type { FileChoice } from '../domain/changes-views.ts';
import type { BranchEntry } from '../domain/project-branches.ts';
import { type ViewedMark, fingerprintDiff, reviewBranchKey, viewedFileKey } from '../domain/viewed-files.ts';
import { VIEWED_FILE_STORE } from './ports.ts';

export interface ViewedFiles {
  readonly isViewed: (file: FileChoice) => boolean;
  readonly chosen: Readonly<Ref<{ marked: boolean; canToggle: boolean }>>;
  readonly setViewed: (marked: boolean) => void;
}

interface OpenRevision {
  readonly key: string;
  readonly patch: string;
  readonly revision: string;
}

export function useViewedFiles(
  projectId: string,
  branch: Readonly<Ref<BranchEntry | undefined>>,
  file: Readonly<Ref<FileChoice | undefined>>,
  liveDiff: Readonly<Ref<DiffOfFile | undefined>>,
): ViewedFiles {
  const store = inject(VIEWED_FILE_STORE);
  if (!store) throw new Error('The viewed file store is not provided: createRendererApp() provides it.');
  const marks = shallowRef(store.read(projectId));
  const verified = shallowRef<ReadonlySet<string>>(new Set());
  const openRevision = shallowRef<OpenRevision>();
  const branchKey = computed(() => (branch.value ? reviewBranchKey(branch.value) : undefined));
  const key = computed(() => (file.value && branchKey.value !== undefined ? viewedFileKey(branchKey.value, file.value) : undefined));
  const patch = computed(() => liveDiff.value?.hunks);
  const ready = computed(() => {
    const revision = openRevision.value;
    return revision && revision.key === key.value && revision.patch === patch.value ? revision : undefined;
  });
  const write = (next: Map<string, ViewedMark>) => {
    marks.value = next;
    store.write(projectId, next);
  };

  watch(
    [key, patch],
    async ([currentKey, currentPatch], _before, onCleanup) => {
      if (currentKey === undefined || currentPatch === undefined) return;
      const read = new AbortController();
      onCleanup(() => {
        read.abort();
      });
      const revision = await fingerprintDiff({ hunks: currentPatch });
      if (read.signal.aborted) return;
      openRevision.value = { key: currentKey, patch: currentPatch, revision };
      confirm(currentKey, revision);
    },
    { immediate: true },
  );

  function setVerified(key: string, isVerified: boolean): void {
    if (verified.value.has(key) === isVerified) return;
    const next = new Set(verified.value);
    if (isVerified) next.add(key);
    else next.delete(key);
    verified.value = next;
  }

  function unmark(key: string): void {
    const next = new Map(marks.value);
    if (next.delete(key)) write(next);
    setVerified(key, false);
  }

  function confirm(key: string, revision: string): void {
    const mark = marks.value.get(key);
    if (!mark) return;
    if (mark.revision === revision) setVerified(key, true);
    else unmark(key);
  }

  function isViewed(file: FileChoice): boolean {
    if (branchKey.value === undefined) return false;
    const key = viewedFileKey(branchKey.value, file);
    return marks.value.has(key) && verified.value.has(key);
  }

  function setViewed(marked: boolean): void {
    const currentKey = key.value;
    if (currentKey === undefined) return;
    if (!marked) {
      unmark(currentKey);
    } else if (ready.value) {
      const next = new Map(marks.value);
      next.set(currentKey, { revision: ready.value.revision });
      write(next);
      setVerified(currentKey, true);
    }
  }

  const chosen = computed(() => {
    const marked = file.value !== undefined && isViewed(file.value);
    return { marked, canToggle: marked || ready.value !== undefined };
  });
  return { isViewed, chosen, setViewed };
}
