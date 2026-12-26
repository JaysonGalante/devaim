import { type Ref, computed, inject, shallowRef } from 'vue';
import type { BranchCommit } from '#shared/contract';
import { findChosenCommit } from '../domain/changes-views.ts';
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

export interface ReviewComments {
  // The comments on the changes of the worktree, the oldest first.
  readonly comments: Readonly<Ref<readonly ReviewComment[]>>;
  // Does what the user asks for. place is the file on screen.
  readonly act: (action: CommentAction, place: CommentPlace) => void;
  // Tells the comments on commits that were written again since. commits are those of the worktree, as last read.
  readonly follow: (commits: readonly BranchCommit[]) => void;
  // Forgets the comments that the agent has taken, but not what the user changed meanwhile.
  readonly forget: (taken: readonly ReviewComment[]) => void;
}

// The comments of the user on the changes of a project, for its agent. They stay on this computer until the agent has them.
export function useReviewComments(projectId: string, worktreePath: Readonly<Ref<string>>): ReviewComments {
  const store = inject(REVIEW_COMMENT_STORE);
  if (!store) throw new Error('The store of the comments is not provided: createRendererApp() provides it.');
  const all = shallowRef(store.read(projectId));

  function keep(comments: readonly ReviewComment[]): void {
    all.value = comments;
    store?.write(projectId, comments.filter(isWritten));
  }

  const comments = computed(() => all.value.filter((comment) => comment.worktreePath === worktreePath.value));

  return {
    comments,
    act(action, place) {
      if (action.kind !== 'open') keep(changeComments(all.value, action, place));
      else
        keep([
          ...all.value,
          { ...place, worktreePath: worktreePath.value, id: action.id, line: action.line, text: '', draft: '', editedAt: place },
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
