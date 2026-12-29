import { useMutation } from '@tanstack/vue-query';
import { type Ref, computed, inject, ref, shallowRef, watch } from 'vue';
import { TERMINAL_GATEWAY } from '#renderer/terminals/index.ts';
import { buildCommentsRequest } from '../domain/agent-requests.ts';
import { type CommentRequest, listBranchesAbove } from '../domain/branch-stack.ts';
import type { ReadFailure } from '../domain/changes.ts';
import { describeRequestedBranch } from '../domain/project-branches.ts';
import { type ReviewComment, isReady } from '../domain/review-comments.ts';
import type { BranchesOfProject } from './use-project-branches.ts';
import type { ReviewComments } from './use-review-comments.ts';

export interface CommentSending {
  // The comments that go to the agent: all those of the branch, but the ones the user still writes in.
  readonly ready: Readonly<Ref<readonly ReviewComment[]>>;
  // Sends them, or first asks the user when that changes more than their branch: isConfirming then holds, for request.
  readonly send: () => void;
  readonly request: Readonly<Ref<CommentRequest | null>>;
  readonly isConfirming: Ref<boolean>;
  readonly confirm: () => void;
  // Whether the agent gets them, or git and GitHub are awaited to know which branches are stacked.
  readonly isSending: Readonly<Ref<boolean>>;
  // Why the agent did not take the last ones, until the user sends some again.
  readonly failure: Readonly<Ref<ReadFailure>>;
  // How many comments the agent has just taken, until the user goes elsewhere or writes another one.
  readonly sentCount: Readonly<Ref<number>>;
}

// Sends the comments on a branch to the agent of the project, in one message. They are forgotten only once the agent has it. place is
// the number of where the user is (useChangesChoice()), and isShown() tells whether they see the tab. With several branches, the
// message names the one of the comments: the agent can run in any of them.
export function useCommentSending(
  projectId: string,
  { comments, forget }: Pick<ReviewComments, 'comments' | 'forget'>,
  {
    branches: { chosen, chosenKey, entries, hasSeveral, isStackRead },
    place,
    isShown,
  }: {
    branches: Pick<BranchesOfProject, 'chosen' | 'chosenKey' | 'entries' | 'hasSeveral' | 'isStackRead'>;
    place: Readonly<Ref<number>>;
    isShown: () => boolean;
  },
): CommentSending {
  const terminals = inject(TERMINAL_GATEWAY);
  if (!terminals) throw new Error('The terminals gateway is not provided: createRendererApp() provides it.');
  const ready = computed(() => comments.value.filter(isReady));
  const lastSent = shallowRef<{ count: number; place: number; left: readonly ReviewComment[] } | null>(null);
  const { mutate, variables, isPending, error, submittedAt } = useMutation({
    mutationFn: async (sent: CommentRequest) => {
      await terminals.sendToAgent(projectId, sent.message, { kind: 'comments', subject: hasSeveral.value ? sent.branch.name : null });
      forget(sent.comments);
      lastSent.value = { count: sent.comments.length, place: place.value, left: comments.value };
    },
  });

  const request = shallowRef<CommentRequest | null>(null);
  const isConfirming = ref(false);
  // The user asked before git and GitHub told which branches are stacked. Going elsewhere takes it back.
  const isAwaitingStack = ref(false);
  watch([chosenKey, isShown], () => {
    isAwaitingStack.value = false;
  });
  watch(isStackRead, () => {
    if (isAwaitingStack.value) send();
  });

  function send(): void {
    isAwaitingStack.value = !isStackRead.value;
    if (!isStackRead.value || !chosen.value || ready.value.length === 0) return;
    const stacked = listBranchesAbove(chosen.value, entries.value);
    const updates = stacked.map(({ entry, base }) => ({ branch: describeRequestedBranch(entry), base }));
    const branch = hasSeveral.value ? describeRequestedBranch(chosen.value) : null;
    request.value = { branch: chosen.value, stacked, comments: ready.value, message: buildCommentsRequest(ready.value, branch, updates) };
    if (chosen.value.worktreePath === null || stacked.length > 0) isConfirming.value = true;
    else confirm();
  }

  function confirm(): void {
    isConfirming.value = false;
    if (request.value) mutate(request.value);
  }

  return {
    ready,
    send,
    request,
    isConfirming,
    confirm,
    isSending: computed(() => isPending.value || isAwaitingStack.value),
    failure: computed(() => ({
      error: variables.value?.branch.key === chosen.value?.key ? error.value : null,
      count: submittedAt.value,
    })),
    sentCount: computed(() => {
      const sent = lastSent.value;
      return sent?.place === place.value && sent.left === comments.value ? sent.count : 0;
    }),
  };
}
