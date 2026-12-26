import { useMutation } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef } from 'vue';
import { TERMINAL_GATEWAY } from '#renderer/terminals/index.ts';
import { buildCommentsRequest } from '../domain/agent-requests.ts';
import type { BranchOption, ReadFailure } from '../domain/changes.ts';
import { type ReviewComment, isReady } from '../domain/review-comments.ts';
import type { ReviewComments } from './use-review-comments.ts';

export interface CommentSending {
  // The comments that go to the agent: all those of the worktree, but the ones the user still writes in.
  readonly ready: Readonly<Ref<readonly ReviewComment[]>>;
  readonly isSending: Readonly<Ref<boolean>>;
  // Why the agent did not take the last ones, until the user sends some again.
  readonly failure: Readonly<Ref<ReadFailure>>;
  // How many comments the agent has just taken, until the user goes elsewhere or writes another one.
  readonly sentCount: Readonly<Ref<number>>;
  readonly send: () => void;
}

// Sends the comments on a worktree to the agent of the project, in one message. They are forgotten only once the agent has
// it. place is the number of where the user is (useChangesChoice()). With several branches, the message names the worktree:
// the agent can run in any of them.
export function useCommentSending(
  projectId: string,
  { comments, forget }: Pick<ReviewComments, 'comments' | 'forget'>,
  {
    worktreePath,
    branches,
    place,
  }: {
    worktreePath: Readonly<Ref<string>>;
    branches: Readonly<Ref<readonly BranchOption[]>>;
    place: Readonly<Ref<number>>;
  },
): CommentSending {
  const terminals = inject(TERMINAL_GATEWAY);
  if (!terminals) throw new Error('The terminals gateway is not provided: createRendererApp() provides it.');
  const ready = computed(() => comments.value.filter(isReady));
  const lastSent = shallowRef<{ count: number; place: number; left: readonly ReviewComment[] } | null>(null);
  const { mutate, variables, isPending, error, submittedAt } = useMutation({
    mutationFn: async (request: { comments: readonly ReviewComment[]; worktreePath: string }) => {
      const namedWorktree = branches.value.length > 1 ? request.worktreePath : null;
      await terminals.sendToAgent(projectId, buildCommentsRequest(request.comments, namedWorktree));
      forget(request.comments);
      lastSent.value = { count: request.comments.length, place: place.value, left: comments.value };
    },
  });
  return {
    ready,
    isSending: isPending,
    failure: computed(() => ({
      error: variables.value?.worktreePath === worktreePath.value ? error.value : null,
      count: submittedAt.value,
    })),
    sentCount: computed(() => {
      const sent = lastSent.value;
      return sent?.place === place.value && sent.left === comments.value ? sent.count : 0;
    }),
    send: () => {
      mutate({ comments: ready.value, worktreePath: worktreePath.value });
    },
  };
}
