import { useMutation } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import { TERMINAL_GATEWAY } from '#renderer/terminals/index.ts';
import { buildOpeningRequest } from '../domain/agent-requests.ts';
import type { BranchOption, ReadFailure } from '../domain/changes.ts';
import type { PullRequestOffer } from '../domain/pull-requests.ts';

export interface PullRequestAsking {
  // Whether the agent has the request for this branch, whose pull request does not show yet.
  readonly isAsked: Readonly<Ref<boolean>>;
  readonly isAsking: Readonly<Ref<boolean>>;
  // Whether the pull request that the user asked for has just come, until they go to another branch.
  readonly isAnswered: Readonly<Ref<boolean>>;
  // Why the agent did not take the last request, until the user asks again.
  readonly failure: Readonly<Ref<ReadFailure>>;
  readonly ask: () => void;
}

// Asks the agent of the project to open the pull request of the branch of a worktree. With several branches, the message
// names the worktree: the agent can run in any of them.
export function usePullRequestAsking(
  projectId: string,
  {
    worktreePath,
    branches,
    offer,
  }: {
    worktreePath: Readonly<Ref<string>>;
    branches: Readonly<Ref<readonly BranchOption[]>>;
    offer: Readonly<Ref<PullRequestOffer | null>>;
  },
): PullRequestAsking {
  const terminals = inject(TERMINAL_GATEWAY);
  if (!terminals) throw new Error('The terminals gateway is not provided: createRendererApp() provides it.');
  const askedWorktrees = shallowRef<readonly string[]>([]);
  const isAnswered = shallowRef(false);
  const { mutate, variables, isPending, error, submittedAt } = useMutation({
    mutationFn: async (askedWorktree: string) => {
      await terminals.sendToAgent(projectId, buildOpeningRequest(branches.value.length > 1 ? askedWorktree : null));
      askedWorktrees.value = [...askedWorktrees.value, askedWorktree];
    },
  });
  const isAsked = computed(() => askedWorktrees.value.includes(worktreePath.value));
  watch(worktreePath, () => {
    isAnswered.value = false;
  });
  // Once the pull request shows, the request is over: the branch can need another one later.
  watch(offer, (nextOffer) => {
    if (nextOffer?.kind !== 'opened') isAnswered.value = false;
    else if (isAsked.value) {
      askedWorktrees.value = askedWorktrees.value.filter((asked) => asked !== worktreePath.value);
      isAnswered.value = true;
    }
  });
  return {
    isAsked,
    isAsking: computed(() => isPending.value && variables.value === worktreePath.value),
    isAnswered,
    failure: computed(() => ({ error: variables.value === worktreePath.value ? error.value : null, count: submittedAt.value })),
    ask: () => {
      mutate(worktreePath.value);
    },
  };
}
