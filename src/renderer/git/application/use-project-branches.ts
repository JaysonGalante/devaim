import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import { PROJECT_GATEWAY, projectsQuery } from '#renderer/projects/index.ts';
import type { ChangesPlace, Project } from '#shared/contract';
import { type BranchEntry, findChangesPlace, findEntry, listBranchEntries } from '../domain/project-branches.ts';
import { CHANGES_CHOICE_STORE, GIT_GATEWAY } from './ports.ts';
import { branchesQuery, pullRequestsQuery } from './queries.ts';
import { type WaitedRead, useWaitedRead } from './use-waited-read.ts';

// How long after a read GitHub and the branches are read again while the tab shows, as nothing tells what changes there.
const READ_INTERVAL_MS = 60_000;

export interface BranchesOfProject {
  readonly project: Readonly<Ref<Project | undefined>>;
  // The branches of the project, and the open pull requests of the user in a stack with them.
  readonly entries: Readonly<Ref<readonly BranchEntry[]>>;
  // Whether the project has several worktrees, so that the user has to choose one.
  readonly hasSeveral: Readonly<Ref<boolean>>;
  // The key of the entry whose changes show: the last one that the user chose, or else the own branch of the project. It stays what
  // the user chose when a pull request outside the project gets its worktree, so that nothing on screen starts afresh.
  readonly chosenKey: Ref<string>;
  readonly chosen: Readonly<Ref<BranchEntry | undefined>>;
  // Where to read its changes. Null until devaim knows what they are compared with.
  readonly place: Readonly<Ref<ChangesPlace | null>>;
  // Whether git and GitHub told which branches are stacked, or failed to.
  readonly isStackRead: Readonly<Ref<boolean>>;
  // How GitHub is read, for all the branches at once. isRead tells that it answered, hasRepository that a repository of the project
  // is there, and isOnGithub that the one of the chosen branch is.
  readonly github: WaitedRead & {
    readonly isRead: Readonly<Ref<boolean>>;
    readonly hasRepository: Readonly<Ref<boolean>>;
    readonly isOnGithub: Readonly<Ref<boolean>>;
    // In milliseconds. 0 until read once.
    readonly readAt: Readonly<Ref<number>>;
  };
  // Reads the branches and GitHub again, such as once the agent commits: a push often follows.
  readonly readAgain: () => void;
}

// The branches of a project, which one the user looks at, and their pull requests on GitHub. All are read while isShown() holds:
// as the tab shows, and every minute.
export function useProjectBranches(projectId: string, isShown: () => boolean): BranchesOfProject {
  const git = inject(GIT_GATEWAY);
  const projects = inject(PROJECT_GATEWAY);
  const choices = inject(CHANGES_CHOICE_STORE);
  if (!git || !projects || !choices) {
    throw new Error('The gateways and the store of the changes are not provided: createRendererApp() provides them.');
  }
  const { data: allProjects } = useQuery(projectsQuery(projects));
  const project = computed(() => allProjects.value?.find((candidate) => candidate.id === projectId));
  const readOptions = () => ({
    enabled: isShown() && project.value !== undefined,
    refetchInterval: READ_INTERVAL_MS,
    refetchIntervalInBackground: true,
  });
  const branchesRead = useQuery(computed(() => ({ ...branchesQuery(git, projectId), ...readOptions() })));
  const githubRead = useQuery(computed(() => ({ ...pullRequestsQuery(git, projectId), ...readOptions() })));

  const entries = computed(() =>
    project.value
      ? listBranchEntries({ project: project.value, branches: branchesRead.data.value, pullRequests: githubRead.data.value })
      : [],
  );
  const hasSeveral = computed(() => entries.value.filter(({ worktreePath }) => worktreePath !== null).length > 1);
  const lastChosen = shallowRef(choices.readBranch(projectId));
  const shownKey = shallowRef(lastChosen.value);
  const own = computed(() => entries.value.find(({ worktreePath }) => worktreePath === project.value?.worktreePath));
  const listed = computed(() => (hasSeveral.value ? findEntry(entries.value, lastChosen.value) : undefined));
  // A pull request outside the project leaves the list once it is merged. It stays while the user looks at it, with the comment that
  // they write there.
  const lastOutside = shallowRef<BranchEntry>();
  watch(
    listed,
    (entry) => {
      if (entry?.worktreePath === null) lastOutside.value = entry;
    },
    { immediate: true, flush: 'sync' },
  );
  // Once it has a worktree, the pull request is the one of that worktree, whatever GitHub says of it later.
  // A branch that left the project is no longer the one chosen, even if it comes back: nothing changes on its own on screen.
  watch(
    [entries, listed],
    () => {
      if (listed.value?.worktreePath) lastChosen.value = listed.value.key;
      else if (project.value && !listed.value && lastOutside.value?.key !== lastChosen.value) {
        lastChosen.value = null;
        shownKey.value = null;
      }
    },
    { immediate: true, flush: 'sync' },
  );
  const chosen = computed(() => listed.value ?? (lastOutside.value?.key === lastChosen.value ? lastOutside.value : undefined) ?? own.value);
  const isGitRead = computed(() => branchesRead.data.value !== undefined || branchesRead.error.value !== null);
  const isGithubRead = computed(() => githubRead.data.value !== undefined || githubRead.error.value !== null);
  // Among several branches, git first tells which one is below. Alone, a branch is on the base branch until GitHub says otherwise.
  const isPlaceKnown = computed(() => !hasSeveral.value || isGitRead.value);
  const place = computed(() =>
    chosen.value && isPlaceKnown.value ? findChangesPlace(chosen.value, entries.value, branchesRead.data.value) : null,
  );

  // The agent renamed a branch, or went to another one: its pull request is not among those read.
  const names = computed(() => branchesRead.data.value?.map(({ name }) => name).join('\n'));
  watch(names, (_, previous) => {
    if (previous !== undefined && isShown()) void githubRead.refetch();
  });

  const githubKey = computed(() => projectId);
  const { failure, isWaiting, refresh } = useWaitedRead(githubRead, githubKey);

  return {
    project,
    entries,
    hasSeveral,
    chosen,
    chosenKey: computed({
      get: () => shownKey.value ?? chosen.value?.key ?? '',
      set: (nextKey) => {
        lastChosen.value = nextKey;
        shownKey.value = nextKey;
        // One outside the project is not known until GitHub answers: devaim opens on a branch that shows at once.
        if (entries.value.some(({ key, worktreePath }) => key === nextKey && worktreePath !== null)) {
          choices.writeBranch(projectId, nextKey);
        }
      },
    }),
    place,
    isStackRead: computed(() => isGitRead.value && isGithubRead.value),
    github: {
      failure,
      isWaiting,
      refresh: async () => {
        void branchesRead.refetch();
        await refresh();
      },
      isRead: computed(() => githubRead.data.value !== undefined),
      hasRepository: computed(() => (githubRead.data.value ?? []).length > 0),
      isOnGithub: computed(() => githubRead.data.value?.some(({ repositoryId }) => repositoryId === chosen.value?.repositoryId) ?? false),
      readAt: githubRead.dataUpdatedAt,
    },
    readAgain: () => {
      if (!isShown()) return;
      void branchesRead.refetch();
      void githubRead.refetch();
    },
  };
}
