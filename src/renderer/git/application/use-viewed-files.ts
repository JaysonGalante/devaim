import { type Ref, computed, inject, onScopeDispose, reactive, shallowRef, watch } from 'vue';
import type { BranchCommit, DiffOfFile, DiffScope } from '#shared/contract';
import type { FileChoice, FileGroup } from '../domain/changes-views.ts';
import type { BranchEntry } from '../domain/project-branches.ts';
import {
  type ViewedMark,
  canInvalidateViewedMark,
  fingerprintDiff,
  isGitFileKey,
  outsideReviewBranchKey,
  reviewBranchKey,
  viewedFileKey,
  viewedScopePrefix,
} from '../domain/viewed-files.ts';
import { VIEWED_FILE_STORE } from './ports.ts';

export interface ViewedFiles {
  readonly branchKey: Readonly<Ref<string | undefined>>;
  readonly openCheckFailed: Readonly<Ref<boolean>>;
  readonly isViewed: (file: FileChoice) => boolean;
  readonly hasMark: (file: FileChoice) => boolean;
  readonly chosen: Readonly<Ref<{ marked: boolean; canToggle: boolean }>>;
  readonly setViewed: (marked: boolean) => Promise<void>;
  readonly planChecks: (entry: BranchEntry, groups: readonly FileGroup[], scopes: readonly DiffScope[]) => ViewedChecks;
  readonly finishChecks: (answers: readonly ViewedAnswer[], absent: readonly SavedMark[], comparisonBase?: string) => void;
}

export interface SavedMark {
  readonly key: string;
  readonly mark: ViewedMark;
  readonly scope: DiffScope;
  // Where a matching outside mark will move once Git verifies the worktree's patch.
  readonly worktreeKey?: string;
}

export interface ViewedCheck extends SavedMark {
  readonly choice: FileChoice;
  // An immutable patch already verified for this branch only needs another checkout check.
  readonly hasVerifiedPatch?: boolean;
}

export interface ViewedAnswer {
  readonly check: SavedMark;
  readonly revision: string | null;
}

interface ViewedChecks {
  readonly checks: readonly ViewedCheck[];
  readonly unlisted: readonly SavedMark[];
}

interface OpenRevision extends ViewedMark {
  readonly key: string;
  readonly patch: string;
  readonly checkoutRead: number;
}

export function useViewedFiles(
  projectId: string,
  branch: Readonly<Ref<BranchEntry | undefined>>,
  file: Readonly<Ref<FileChoice | undefined>>,
  open: {
    diff: Readonly<Ref<DiffOfFile | undefined>>;
    failed: Readonly<Ref<boolean>>;
    comparisonBase: Readonly<Ref<string | undefined>>;
    readAt: Readonly<Ref<number>>;
    commits: Readonly<Ref<readonly BranchCommit[] | undefined>>;
  },
  verifyBranch: (branch: BranchEntry) => Promise<boolean>,
): ViewedFiles {
  const store = inject(VIEWED_FILE_STORE);
  if (!store) throw new Error('The viewed file store is not provided: createRendererApp() provides it.');
  const marks = shallowRef(store.read(projectId));
  const verified = shallowRef<ReadonlyMap<string, string | undefined>>(new Map());
  const openRevision = shallowRef<OpenRevision>();
  const openCheckFailed = shallowRef(false);
  const branchKey = computed(() => (branch.value ? reviewBranchKey(branch.value) : undefined));
  const key = computed(() => (file.value && branchKey.value !== undefined ? viewedFileKey(branchKey.value, file.value) : undefined));
  const patch = computed(() => open.diff.value?.hunks);
  const base = computed(() => (file.value?.scope.kind === 'committed' ? open.comparisonBase.value : undefined));
  const checkoutRead = shallowRef(0);
  const pendingCommitToggles = reactive(new Set<string>());
  const isTogglingCommit = computed(() => key.value !== undefined && pendingCommitToggles.has(key.value));
  let isCheckingCheckout = false;
  onScopeDispose(() => {
    pendingCommitToggles.clear();
  });
  watch([open.readAt, open.commits], ([, commits], [, previous]) => {
    if (file.value?.scope.kind !== 'commit') return;
    // Let an unchanged automatic poll share a slow checkout check. A new commit list needs a new check.
    if (commits !== previous || (!isCheckingCheckout && !isTogglingCommit.value)) checkoutRead.value += 1;
  });
  const ready = computed(() => {
    const revision = openRevision.value;
    return revision &&
      revision.key === key.value &&
      revision.patch === patch.value &&
      revision.comparisonBase === base.value &&
      revision.checkoutRead === checkoutRead.value
      ? revision
      : undefined;
  });
  const write = (next: ReadonlyMap<string, ViewedMark>) => {
    marks.value = next;
    store.write(projectId, next);
  };

  watch(
    [key, patch, open.failed, base, checkoutRead],
    async ([currentKey, currentPatch, failed, comparisonBase, currentCheckoutRead], _before, onCleanup) => {
      openCheckFailed.value = false;
      openRevision.value = undefined;
      if (currentKey === undefined) return;
      if (failed) setVerified(currentKey, false);
      if (currentPatch === undefined) return;
      const currentBranch = branch.value;
      const scope = file.value?.scope;
      if (!currentBranch || !scope || (scope.kind === 'committed' && comparisonBase === undefined)) return;
      // Coming back to the same patch still has to verify which branch supplied this read.
      const read = new AbortController();
      const mark = marks.value.get(currentKey);
      isCheckingCheckout = true;
      onCleanup(() => {
        read.abort();
        isCheckingCheckout = false;
      });
      try {
        const [revision, matches] = await Promise.all([fingerprintDiff({ hunks: currentPatch }), verifyBranch(currentBranch)]);
        if (read.signal.aborted) return;
        if (!matches) {
          setVerified(currentKey, false);
          openCheckFailed.value = true;
          return;
        }
        openRevision.value = { key: currentKey, patch: currentPatch, revision, comparisonBase, checkoutRead: currentCheckoutRead };
        // A selected file may have been opened between sweeps. Verify its saved mark against the read on screen.
        if (mark && marks.value.get(currentKey) === mark) {
          if (revision === mark.revision) setVerified(currentKey, true, comparisonBase);
          else setVerified(currentKey, false);
        }
      } catch {
        if (!read.signal.aborted) {
          setVerified(currentKey, false);
          openCheckFailed.value = true;
        }
      } finally {
        if (!read.signal.aborted) isCheckingCheckout = false;
      }
    },
    { immediate: true },
  );

  function setVerified(key: string, isVerified: boolean, comparisonBase?: string): void {
    if (verified.value.has(key) === isVerified && (!isVerified || verified.value.get(key) === comparisonBase)) return;
    const next = new Map(verified.value);
    if (isVerified) next.set(key, comparisonBase);
    else next.delete(key);
    verified.value = next;
  }

  function hasMark(file: FileChoice): boolean {
    return branchKey.value !== undefined && marks.value.has(viewedFileKey(branchKey.value, file));
  }

  function isViewed(file: FileChoice): boolean {
    if (branchKey.value === undefined) return false;
    const key = viewedFileKey(branchKey.value, file);
    if (!marks.value.has(key) || !verified.value.has(key)) return false;
    if (file.scope.kind !== 'committed') return true;
    return open.comparisonBase.value !== undefined && verified.value.get(key) === open.comparisonBase.value;
  }

  async function confirmCommitToggle(entry: BranchEntry, currentKey: string, save: () => void): Promise<void> {
    if (pendingCommitToggles.has(currentKey)) return;
    pendingCommitToggles.add(currentKey);
    try {
      // The immutable patch can still be open while the worktree switches away from its named branch.
      const current = await verifyBranch(entry).catch(() => false);
      if (!pendingCommitToggles.has(currentKey)) return;
      if (current) {
        save();
        return;
      }
      setVerified(currentKey, false);
      openCheckFailed.value = true;
      if (key.value === currentKey) openRevision.value = undefined;
    } finally {
      pendingCommitToggles.delete(currentKey);
    }
  }

  async function setViewed(marked: boolean): Promise<void> {
    const currentKey = key.value;
    const choice = file.value;
    const entry = branch.value;
    const currentRevision = ready.value;
    if (currentKey === undefined || !choice || !entry || (marked && !currentRevision)) return;
    const previous = marks.value.get(currentKey);
    if (!marked && !previous) return;
    const revision = marked ? currentRevision : undefined;
    const save = () => {
      // Apply to the entry that was toggled, even if another diff now shows.
      if (marks.value.get(currentKey) !== previous) return;
      const next = new Map(marks.value);
      if (revision) next.set(currentKey, { revision: revision.revision, comparisonBase: revision.comparisonBase });
      else next.delete(currentKey);
      const outside = outsideReviewBranchKey(entry);
      if (outside !== undefined) {
        const outsideKey = viewedFileKey(outside, choice);
        // An explicit choice also consumes a saved outside mark for exactly this patch.
        if (next.get(outsideKey)?.revision === (revision ?? previous)?.revision) next.delete(outsideKey);
      }
      write(next);
      setVerified(currentKey, marked, revision?.comparisonBase);
    };
    if (choice.scope.kind === 'commit' && entry.worktreePath !== null) {
      if (currentRevision) await confirmCommitToggle(entry, currentKey, save);
    } else {
      save();
    }
  }

  function planChecks(entry: BranchEntry, groups: readonly FileGroup[], scopes: readonly DiffScope[]): ViewedChecks {
    if (marks.value.size === 0) return { checks: [], unlisted: [] };
    const branch = reviewBranchKey(entry);
    const outside = outsideReviewBranchKey(entry);
    const listed = new Set<string>();
    const checks: ViewedCheck[] = [];
    for (const { files, scope } of groups) {
      for (const file of files) {
        const choice = { file, scope };
        const key = viewedFileKey(branch, choice);
        listed.add(key);
        const mark = marks.value.get(key);
        if (mark) {
          checks.push({ key, choice, mark, scope, hasVerifiedPatch: scope.kind === 'commit' && verified.value.has(key) });
        } else if (outside !== undefined) {
          const outsideKey = viewedFileKey(outside, choice);
          const outsideMark = marks.value.get(outsideKey);
          if (outsideMark) checks.push({ key: outsideKey, choice, mark: outsideMark, scope, worktreeKey: key });
        }
      }
    }
    // Comment-only entries can be omitted from one view and still be reviewable in another.
    const prefixes = scopes.map((scope) => ({ prefix: viewedScopePrefix(branch, scope), scope }));
    const unlisted: SavedMark[] = [];
    for (const [key, mark] of marks.value) {
      if (listed.has(key) || !isGitFileKey(key)) continue;
      const scope = prefixes.find(({ prefix }) => key.startsWith(prefix))?.scope;
      if (scope) unlisted.push({ key, mark, scope });
    }
    return { checks, unlisted };
  }

  function finishChecks(answers: readonly ViewedAnswer[], absent: readonly SavedMark[], comparisonBase?: string): void {
    const nextMarks = new Map(marks.value);
    const nextVerified = new Map(verified.value);
    let moved = false;
    for (const { key, mark } of absent) {
      if (nextMarks.get(key) !== mark) continue;
      nextMarks.delete(key);
      nextVerified.delete(key);
    }
    for (const {
      check: { key, mark, scope, worktreeKey },
      revision,
    } of answers) {
      // The user can unmark and mark the same patch again while a check runs.
      if (nextMarks.get(key) !== mark) continue;
      const base = scope.kind === 'committed' ? comparisonBase : undefined;
      if (worktreeKey !== undefined) {
        // A worktree may be behind the pull request. Never dispose of its mark because the local patch differs.
        if (revision !== mark.revision || nextMarks.has(worktreeKey)) continue;
        nextMarks.delete(key);
        nextVerified.delete(key);
        nextMarks.set(worktreeKey, { revision, comparisonBase: base });
        nextVerified.set(worktreeKey, base);
        moved = true;
      } else if (revision === mark.revision) nextVerified.set(key, base);
      else {
        nextVerified.delete(key);
        if (revision !== null && canInvalidateViewedMark(mark, scope, comparisonBase)) nextMarks.delete(key);
      }
    }
    if (moved || nextMarks.size !== marks.value.size) write(nextMarks);
    verified.value = nextVerified;
  }

  const chosen = computed(() => {
    const marked = file.value !== undefined && isViewed(file.value);
    const canToggle = ready.value !== undefined || (marked && file.value.scope.kind !== 'commit');
    return { marked, canToggle: canToggle && !isTogglingCommit.value };
  });
  return { branchKey, openCheckFailed, isViewed, hasMark, chosen, setViewed, planChecks, finishChecks };
}
