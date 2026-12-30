import { CancelledError, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, onScopeDispose, shallowRef, watch } from 'vue';
import type { BranchChanges, ChangesPlace, DiffScope } from '#shared/contract';
import { type ChangesViewId, type FileGroup, placeForDiff } from '../domain/changes-views.ts';
import type { BranchEntry } from '../domain/project-branches.ts';
import { canInvalidateViewedMark, fingerprintDiff, viewedFileKey } from '../domain/viewed-files.ts';
import type { GitGateway } from './ports.ts';
import { changesQuery, diffQuery } from './queries.ts';
import type { ChangesChoice } from './use-changes-choice.ts';
import type { SavedMark, ViewedAnswer, ViewedCheck, ViewedFiles } from './use-viewed-files.ts';
import { isReviewBranchCurrent, readWithinReviewDeadline } from './viewed-queries.ts';

const SIMULTANEOUS_CHECKS = 3;

interface ReviewRead {
  readonly place: ChangesPlace;
  readonly branch: string;
  readonly entry: BranchEntry;
  readonly groups: readonly FileGroup[];
  readonly scopes: readonly DiffScope[];
  readonly comparisonBase: string;
  readonly signal: AbortSignal;
}

export function useViewedRefresh(
  git: GitGateway,
  projectId: string,
  viewed: ViewedFiles,
  choice: Pick<ChangesChoice, 'groups' | 'view' | 'commit'>,
  source: {
    place: Readonly<Ref<ChangesPlace | null>>;
    readAt: Readonly<Ref<number>>;
    changes: Readonly<Ref<BranchChanges | undefined>>;
    branch: Readonly<Ref<BranchEntry | undefined>>;
    isShown: () => boolean;
    refreshOpenDiff: () => void;
    refreshUnmarkedOpenDiff: () => void;
  },
): Readonly<Ref<boolean>> {
  const cache = useQueryClient();
  const failed = shallowRef(false);
  const context = computed(() => {
    const branch = viewed.branchKey.value;
    const view = choice.view.value;
    const place = source.place.value;
    if (!source.isShown() || branch === undefined || !view || !place) return null;
    const commit = view === 'commits' ? choice.commit.value?.hash : undefined;
    // The requested ref can start resolving between two lists, without a change of place.
    const comparisonBase = view === 'branch' ? source.changes.value?.baseBranch : undefined;
    return JSON.stringify([branch, view, place, commit ?? null, comparisonBase ?? null]);
  });
  let review = new AbortController();
  let pending: ReviewRead | undefined;
  let isRunning = false;
  watch(
    context,
    () => {
      review.abort();
      review = new AbortController();
      pending = undefined;
      failed.value = false;
    },
    { flush: 'sync' },
  );
  onScopeDispose(() => {
    review.abort();
    pending = undefined;
  });

  watch(
    [context, source.readAt],
    async () => {
      const { value: place } = source.place;
      const { value: branch } = viewed.branchKey;
      const { value: entry } = source.branch;
      const { value: changes } = source.changes;
      const { value: view } = choice.view;
      if (context.value === null || !place || branch === undefined || !entry || !changes || !view) return;
      // Vue Query can still be applying the newly chosen place. Never use the previous branch's file list in a check.
      if (cache.getQueryData(changesQuery(git, projectId, place).queryKey) !== changes) return;
      pending = {
        place,
        branch,
        entry,
        groups: choice.groups.value,
        scopes: liveScopes(view, changes),
        comparisonBase: changes.baseBranch,
        signal: review.signal,
      };
      if (isRunning) return;
      await drain();
    },
    { immediate: true, flush: 'post' },
  );

  async function drain(): Promise<void> {
    isRunning = true;
    try {
      let read = pending;
      while (read) {
        pending = undefined;
        try {
          const hadFailures = await checkReview(read);
          if (!read.signal.aborted) failed.value = hadFailures;
        } catch {
          if (!read.signal.aborted) {
            failed.value = true;
            source.refreshOpenDiff();
          }
        } finally {
          if (!read.signal.aborted) source.refreshUnmarkedOpenDiff();
        }
        read = pending;
      }
    } finally {
      isRunning = false;
    }
  }

  async function checkReview(read: ReviewRead): Promise<boolean> {
    const hasEnded = () => read.signal.aborted;
    const { checks, unlisted } = viewed.planChecks(read.entry, read.groups, read.scopes);
    if (checks.length === 0 && unlisted.length === 0) return false;
    // Worktree file lists and diffs only belong to this review if Git confirms its branch around the reads.
    const needsBranchCheck = read.place.outside === undefined;
    let completed = false;
    try {
      if (needsBranchCheck && !(await isReviewBranchCurrent(git, projectId, read.entry))) {
        if (!hasEnded()) source.refreshOpenDiff();
        return true;
      }
      if (hasEnded()) return false;
      const answers = await runChecks(read, checks);
      const inventory =
        unlisted.length > 0 && !hasEnded() ? await readWithinReviewDeadline(git.fetchChanges(projectId, read.place)) : undefined;
      const absent = inventory ? findAbsent(read, unlisted, inventory) : [];
      if (needsBranchCheck && !hasEnded() && !(await isReviewBranchCurrent(git, projectId, read.entry))) return true;
      if (!hasEnded()) viewed.finishChecks(answers, absent, read.comparisonBase);
      completed = true;
      return answers.some(({ revision }) => revision === null);
    } finally {
      // Only a completed check can continue to count in this view. A provenance or inventory failure preserves all marks.
      if (!completed && !hasEnded()) {
        viewed.finishChecks(
          [...checks, ...unlisted].map((check) => ({ check, revision: null })),
          [],
        );
      }
    }
  }

  function findAbsent(read: ReviewRead, unlisted: readonly SavedMark[], changes: BranchChanges): readonly SavedMark[] {
    // The visible list might have arrived before Git told us its branch changed.
    const keys = new Set<string>();
    for (const scope of read.scopes) {
      const files = scope.kind === 'uncommitted' ? changes.uncommitted : changes.committed?.files;
      // A missing comparison base does not prove a committed patch disappeared.
      if (files) {
        for (const file of files) keys.add(viewedFileKey(read.branch, { file, scope }));
      }
    }
    const comparisonBase = changes.committed ? changes.baseBranch : undefined;
    return unlisted.filter(({ key, mark, scope }) => !keys.has(key) && canInvalidateViewedMark(mark, scope, comparisonBase));
  }

  async function runChecks(read: ReviewRead, checks: readonly ViewedCheck[]): Promise<ViewedAnswer[]> {
    let next = 0;
    const answers: ViewedAnswer[] = [];
    const hasEnded = () => read.signal.aborted;
    async function worker(): Promise<void> {
      for (let check = checks[next++]; check && !hasEnded(); check = checks[next++]) {
        if (check.hasVerifiedPatch) {
          answers.push({ check, revision: check.mark.revision });
          continue;
        }
        try {
          const place = placeForDiff(read.place, check.scope, read.comparisonBase);
          const query = diffQuery(git, projectId, check.choice, place, read.branch);
          if (check.scope.kind !== 'commit' && cache.getQueryState(query.queryKey)?.fetchStatus === 'fetching') {
            // An open diff can predate this review even when the pull request is outside the project.
            // Its replacement still updates the query on screen.
            await cache.cancelQueries({ queryKey: query.queryKey, exact: true });
          }
          if (hasEnded()) return;
          const { diff } = await cache.query({ ...query, gcTime: 0 });
          const revision = await fingerprintDiff(diff);
          answers.push({ check, revision });
        } catch (error) {
          if (hasEnded() || error instanceof CancelledError) continue;
          answers.push({ check, revision: null });
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(checks.length, SIMULTANEOUS_CHECKS) }, worker));
    return answers;
  }
  return failed;
}

function liveScopes(view: ChangesViewId, changes: BranchChanges): DiffScope[] {
  if (view === 'commits') return [];
  const scopes: DiffScope[] = [{ kind: 'uncommitted' }];
  if (view === 'branch' && changes.committed) scopes.push({ kind: 'committed' });
  return scopes;
}
