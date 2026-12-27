import { type Ref, computed, inject, watch } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import type { BranchChanges } from '#shared/contract';
import type { ReadFailure } from '../domain/changes.ts';
import { type PullRequestOffer, findPullRequestOffer } from '../domain/pull-requests.ts';
import type { BranchesOfProject } from './use-project-branches.ts';

export interface PullRequestOfBranch {
  // What to show of the pull request. Null when there is nothing. While it is first read, the bar keeps its room: nothing
  // moves under the pointer of the user once it is there.
  readonly offer: Readonly<Ref<PullRequestOffer | null>>;
  readonly open: (url: string) => void;
}

// The pull request of the branch that the user looks at, on GitHub. GitHub is read again when the branch gets a commit, as a push
// often follows.
export function usePullRequest(
  { project, chosen, github, readAgain }: Pick<BranchesOfProject, 'project' | 'chosen' | 'github' | 'readAgain'>,
  { changes, changesFailure }: { changes: Readonly<Ref<BranchChanges | undefined>>; changesFailure: Readonly<Ref<ReadFailure>> },
): PullRequestOfBranch {
  const desktop = inject(DESKTOP_GATEWAY);
  if (!desktop) throw new Error('The desktop gateway is not provided: createRendererApp() provides it.');

  // Null while the commits of the branch are not known.
  const newestCommit = computed(() => (changes.value?.committed ? (changes.value.committed.commits.at(-1)?.hash ?? '') : null));
  watch(newestCommit, (next, previous) => {
    if (next !== null && previous !== null) readAgain();
  });

  const offer = computed((): PullRequestOffer | null => {
    if (!project.value || !chosen.value) return null;
    if (!github.isRead.value) return github.failure.value.error === null ? { kind: 'reading' } : null;
    if (!github.isOnGithub.value) return null;
    const known = findPullRequestOffer(chosen.value.pullRequest, changes.value, project.value.type);
    const isWaitingForChanges = changes.value === undefined && changesFailure.value.error === null;
    return known ?? (isWaitingForChanges ? { kind: 'reading' } : null);
  });

  return {
    offer,
    open: (url) => {
      void desktop.openExternal(url);
    },
  };
}
