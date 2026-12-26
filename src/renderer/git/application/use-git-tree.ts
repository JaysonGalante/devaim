import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, onScopeDispose, shallowRef } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import { PROJECT_GATEWAY, removeTrackedBranch } from '#renderer/projects/index.ts';
import type { GitTree } from '#shared/contract';
import { listRemovableWorktrees } from '../domain/git-tree.ts';
import { GIT_GATEWAY } from './ports.ts';
import { gitTreeQuery } from './queries.ts';

export interface GitTreeOfProject {
  // The tree, as last read. Undefined until read once.
  readonly tree: Readonly<Ref<GitTree | undefined>>;
  readonly isReading: Readonly<Ref<boolean>>;
  // When the tree was last read, in milliseconds. 0 until read once.
  readonly readAt: Readonly<Ref<number>>;
  // Why the last Remove failed, until the next one or Refresh, else why the last read failed, until one works. failures
  // counts both, so that a screen reader says each one, even in the same words.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  // The worktrees that the user takes off the list, until the tree is read without them.
  readonly removingWorktrees: Readonly<Ref<ReadonlySet<string>>>;
  // Reads the tree again. Resolves once it is read, or once that failed.
  readonly refresh: () => Promise<void>;
  // Takes the worktree of a branch off the list of the project. Resolves once the tree is read again, or once it failed.
  // A second call for a worktree is ignored while the first one runs.
  readonly remove: (worktreePath: string) => Promise<void>;
  readonly openPullRequest: (url: string) => void;
}

// The branches of a project, their pull requests and their commits. The tree is read as its screen mounts and on Refresh.
// It is also read when what it comes from changes in devaim: the branches of the project, the repositories or the GitHub
// account.
export function useGitTree(projectId: string): GitTreeOfProject {
  const git = inject(GIT_GATEWAY);
  const projects = inject(PROJECT_GATEWAY);
  const desktop = inject(DESKTOP_GATEWAY);
  if (!git || !projects || !desktop)
    throw new Error('The git, projects and desktop gateways are not provided: createRendererApp() provides them.');
  const queryClient = useQueryClient();
  const treeQuery = gitTreeQuery(git, projectId);
  const { data: tree, dataUpdatedAt, isFetching, error: readError, errorUpdateCount, refetch } = useQuery(treeQuery);
  const removalError = shallowRef<unknown>(null);
  const removalFailures = shallowRef(0);
  const removingWorktrees = shallowRef<ReadonlySet<string>>(new Set());

  // The tree goes with its tab. The tab of a project that moved would else show the tree of the old place at first.
  onScopeDispose(() => {
    queryClient.removeQueries({ queryKey: treeQuery.queryKey, exact: true });
  });

  function setRemoving(worktreePath: string, isRemoving: boolean): void {
    const next = new Set(removingWorktrees.value);
    if (isRemoving) next.add(worktreePath);
    else next.delete(worktreePath);
    removingWorktrees.value = next;
  }

  return {
    tree,
    isReading: isFetching,
    readAt: dataUpdatedAt,
    error: computed(() => removalError.value ?? readError.value),
    failures: computed(() => removalFailures.value + errorUpdateCount.value),
    removingWorktrees,
    refresh: async () => {
      removalError.value = null;
      await refetch({ cancelRefetch: false });
    },
    remove: async (worktreePath) => {
      if (removingWorktrees.value.has(worktreePath)) return;
      removalError.value = null;
      setRemoving(worktreePath, true);
      try {
        await removeTrackedBranch({ queryClient, projects }, projectId, worktreePath);
        // The change of the project marked the tree stale, so it is being read: this waits for that read.
        if (listRemovableWorktrees(tree.value?.groups ?? []).includes(worktreePath)) await refetch({ cancelRefetch: false });
      } catch (error) {
        removalError.value = error;
        removalFailures.value += 1;
      } finally {
        setRemoving(worktreePath, false);
      }
    },
    openPullRequest: (url) => {
      void desktop.openExternal(url);
    },
  };
}
