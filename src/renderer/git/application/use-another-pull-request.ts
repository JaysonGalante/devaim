import { useMutation } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef } from 'vue';
import { TERMINAL_GATEWAY } from '#renderer/terminals/index.ts';
import { buildAnotherRequest } from '../domain/agent-requests.ts';
import type { ReadFailure } from '../domain/changes.ts';
import { findTopOfStack } from '../domain/branch-stack.ts';
import { type BranchEntry, describeRequestedBranch } from '../domain/project-branches.ts';
import type { BranchesOfProject } from './use-project-branches.ts';

export interface AnotherPullRequest {
  // The branch that the next pull request goes on top of. Null when the user cannot ask for one: no pull request is open, or the
  // project does not end with one.
  readonly top: Readonly<Ref<BranchEntry | null>>;
  // Whether the agent has the request for a pull request there, which does not show yet.
  readonly isAsked: Readonly<Ref<boolean>>;
  readonly failure: Readonly<Ref<ReadFailure>>;
  readonly ask: () => void;
}

// Asks the agent of the project for the next pull request of its stack.
export function useAnotherPullRequest(
  projectId: string,
  { project, chosen, entries }: Pick<BranchesOfProject, 'project' | 'chosen' | 'entries'>,
): AnotherPullRequest {
  const terminals = inject(TERMINAL_GATEWAY);
  if (!terminals) throw new Error('The terminals gateway is not provided: createRendererApp() provides it.');
  const lastAsked = shallowRef<string | null>(null);
  const top = computed(() =>
    project.value && project.value.type !== 'dri' && chosen.value ? findTopOfStack(chosen.value, entries.value) : null,
  );
  // Another text once the pull request shows, with a worktree or without one: it is on top, or stacked on the one that was.
  const stackEnd = computed(() => {
    const { value: end } = top;
    return end && [end, ...entries.value.filter(({ below, pullRequest }) => below === end.id && pullRequest)].map(({ id }) => id).join(' ');
  });
  const { mutate, error, submittedAt } = useMutation({
    mutationFn: async (branch: BranchEntry) => {
      const { value: askedEnd } = stackEnd;
      await terminals.sendToAgent(projectId, buildAnotherRequest(describeRequestedBranch(branch)), {
        kind: 'another-pull-request',
        subject: branch.name,
      });
      lastAsked.value = askedEnd;
    },
  });
  return {
    top,
    isAsked: computed(() => lastAsked.value !== null && lastAsked.value === stackEnd.value),
    failure: computed(() => ({ error: error.value, count: submittedAt.value })),
    ask: () => {
      if (top.value) mutate(top.value);
    },
  };
}
