import { useMutation } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import { TERMINAL_GATEWAY } from '#renderer/terminals/index.ts';
import { buildOpeningRequest } from '../domain/agent-requests.ts';
import type { ReadFailure } from '../domain/changes.ts';
import { describeRequestedBranch } from '../domain/project-branches.ts';
import type { PullRequestOffer } from '../domain/pull-requests.ts';
import type { BranchesOfProject } from './use-project-branches.ts';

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

// Asks the agent of the project to open the pull request of the branch that the user looks at. With several branches, the message
// names it, and the one that it is stacked on: the agent can run in any of them.
export function usePullRequestAsking(
  projectId: string,
  { chosen, chosenKey, entries, hasSeveral }: Pick<BranchesOfProject, 'chosen' | 'chosenKey' | 'entries' | 'hasSeveral'>,
  offer: Readonly<Ref<PullRequestOffer | null>>,
): PullRequestAsking {
  const terminals = inject(TERMINAL_GATEWAY);
  if (!terminals) throw new Error('The terminals gateway is not provided: createRendererApp() provides it.');
  const askedKeys = shallowRef<readonly string[]>([]);
  const isAnswered = shallowRef(false);
  const { mutate, variables, isPending, error, submittedAt } = useMutation({
    mutationFn: async (askedKey: string) => {
      const subject = hasSeveral.value ? (chosen.value?.name ?? null) : null;
      await terminals.sendToAgent(projectId, buildRequest(), { kind: 'pull-request', subject });
      askedKeys.value = [...askedKeys.value, askedKey];
    },
  });
  function buildRequest(): string {
    if (!hasSeveral.value || !chosen.value) return buildOpeningRequest(null);
    const below = entries.value.find(({ id }) => id === chosen.value?.below);
    return buildOpeningRequest(describeRequestedBranch(chosen.value), below ? describeRequestedBranch(below) : null);
  }
  const isAsked = computed(() => askedKeys.value.includes(chosenKey.value));
  watch(chosenKey, () => {
    isAnswered.value = false;
  });
  // Once the pull request shows, the request is over: the branch can need another one later.
  watch(offer, (nextOffer) => {
    if (nextOffer?.kind !== 'opened') isAnswered.value = false;
    else if (isAsked.value) {
      askedKeys.value = askedKeys.value.filter((asked) => asked !== chosenKey.value);
      isAnswered.value = true;
    }
  });
  return {
    isAsked,
    isAsking: computed(() => isPending.value && variables.value === chosenKey.value),
    isAnswered,
    failure: computed(() => ({ error: variables.value === chosenKey.value ? error.value : null, count: submittedAt.value })),
    ask: () => {
      mutate(chosenKey.value);
    },
  };
}
