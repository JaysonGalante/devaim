import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import type { BranchCommit } from '#shared/contract';
import { findChosenCommit } from '../domain/changes-views.ts';
import { moveToWorktrees } from '../domain/project-branches.ts';
import {
  type CommentAction,
  type CommentPlace,
  type ReviewComment,
  changeComments,
  followCommits,
  isWritten,
  takeComments,
} from '../domain/review-comments.ts';
import { REVIEW_COMMENT_STORE } from './ports.ts';
import type { BranchesOfProject } from './use-project-branches.ts';

export interface ReviewComments {
  // The comments on the changes of the branch, the oldest first.
  readonly comments: Readonly<Ref<readonly ReviewComment[]>>;
  // How many the user wrote on each branch of the project, by its key.
  readonly counts: Readonly<Ref<ReadonlyMap<string, number>>>;
  // Does what the user asks for. place is the file on screen.
  readonly act: (action: CommentAction, place: CommentPlace) => void;
  // Tells the comments on commits that were written again since. commits are those of the branch, as last read.
  readonly follow: (commits: readonly BranchCommit[]) => void;
  // Forgets the comments that the agent has taken, but not what the user changed meanwhile.
  readonly forget: (taken: readonly ReviewComment[]) => void;
}

// The comments of the user on the changes of a project, for its agent. They stay on this computer until the agent has them.
export function useReviewComments(projectId: string, { chosen, entries }: Pick<BranchesOfProject, 'chosen' | 'entries'>): ReviewComments {
  const store = inject(REVIEW_COMMENT_STORE);
  if (!store) throw new Error('The store of the comments is not provided: createRendererApp() provides it.');
  const all = shallowRef(store.read(projectId));

  function keep(comments: readonly ReviewComment[]): void {
    all.value = comments;
    store?.write(projectId, comments.filter(isWritten));
  }

  // At once, so that an open editor stays on screen.
  watch(
    entries,
    (nextEntries) => {
      const moved = moveToWorktrees(all.value, nextEntries);
      if (moved !== all.value) keep(moved);
    },
    { immediate: true, flush: 'sync' },
  );

  const branchKey = computed(() => chosen.value?.key ?? '');
  const comments = computed(() => all.value.filter((comment) => comment.worktreePath === branchKey.value));

  const counts = computed(() => {
    const written = new Map<string, number>();
    for (const { worktreePath: key } of all.value.filter(isWritten)) written.set(key, (written.get(key) ?? 0) + 1);
    return written;
  });

  return {
    comments,
    counts,
    act(action, place) {
      if (action.kind !== 'open') keep(changeComments(all.value, action, place));
      else
        keep([
          ...all.value,
          { ...place, worktreePath: branchKey.value, id: action.id, line: action.line, text: '', draft: '', editedAt: place },
        ]);
    },
    follow(commits) {
      const here = comments.value;
      const followed = followCommits(here, (commit) => findChosenCommit(commits, commit));
      if (followed !== here) keep(all.value.map((comment) => followed[here.indexOf(comment)] ?? comment));
    },
    forget(taken) {
      keep(takeComments(all.value, taken));
    },
  };
}
