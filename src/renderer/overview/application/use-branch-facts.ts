import { type Ref, computed, inject } from 'vue';
import { GIT_GATEWAY, branchesQuery, listBranchEntries, repositoryPullRequestsQuery } from '#renderer/git/index.ts';
import type { Project } from '#shared/contract';
import type { ProjectFacts } from '../domain/live-status.ts';
import { listRepositoryIds } from '../domain/repositories.ts';
import { useReads } from './use-reads.ts';

// Nothing tells devaim what changes in git, on GitHub and in the copied pages of a project that no screen shows.
export const POLLING = { refetchInterval: 60_000, refetchIntervalInBackground: true };

// How the repositories of the projects are read on GitHub.
export interface GithubReading {
  // Why one of them could not be read the last time. Null when each one was. What was read before stays.
  readonly error: Readonly<Ref<unknown>>;
  readonly isReading: Readonly<Ref<boolean>>;
  // When the one read the longest ago was, in milliseconds. 0 until each one was read.
  readonly readAt: Readonly<Ref<number>>;
}

export interface BranchFactsOfProjects {
  readonly findBranchFacts: (project: Project) => Pick<ProjectFacts, 'branches' | 'hasHadPullRequest'>;
  readonly github: GithubReading;
  readonly readAgain: () => void;
}

// What git and GitHub say of the branches of every project.
export function useBranchFacts(projects: Readonly<Ref<readonly Project[]>>): BranchFactsOfProjects {
  const git = inject(GIT_GATEWAY);
  if (!git) throw new Error('The git gateway is not provided: createRendererApp() provides it.');
  const branches = useReads(
    () => projects.value.map(({ id }) => id),
    (projectId) => ({ ...branchesQuery(git, projectId), ...POLLING }),
  );
  const repositories = useReads(
    () => listRepositoryIds(projects.value),
    (repositoryId) => ({ ...repositoryPullRequestsQuery(git, repositoryId), ...POLLING }),
  );
  const pullRequests = computed(() => repositories.list().flatMap(({ data }) => (data ? [data] : [])));

  function findBranchFacts(project: Project): Pick<ProjectFacts, 'branches' | 'hasHadPullRequest'> {
    const known = branches.byKey().get(project.id)?.data;
    const onBaseBranch = new Set(known?.flatMap(({ worktreePath, name, baseBranch }) => (name === baseBranch ? [worktreePath] : [])));
    // The repositories also give the pull requests of the other projects, which have no worktree in this one.
    const entries = listBranchEntries({ project, branches: known, pullRequests: pullRequests.value }).filter(
      ({ worktreePath }) => worktreePath !== null && !onBaseBranch.has(worktreePath),
    );
    const hasPullRequest = (repositoryId: string | undefined, name: string) =>
      pullRequests.value.some(
        (repository) => repository.repositoryId === repositoryId && repository.pullRequests.some(({ headRefName }) => headRefName === name),
      );
    return { branches: entries, hasHadPullRequest: entries.some(({ repositoryId, name }) => hasPullRequest(repositoryId, name)) };
  }

  // A read that never worked loses its error as it runs again: the last reason stays until every read ends.
  const githubError = computed<unknown>((last) => {
    const reads = repositories.list();
    if (last && reads.some(({ isPending }) => isPending)) return last;
    return reads.find(({ error }) => error !== null)?.error ?? null;
  });

  return {
    findBranchFacts,
    github: {
      error: githubError,
      isReading: computed(() => repositories.list().some(({ isFetching }) => isFetching)),
      readAt: computed(() => findOldestRead(repositories.list().map(({ dataUpdatedAt }) => dataUpdatedAt))),
    },
    readAgain: () => {
      for (const read of [...branches.list(), ...repositories.list()]) void read.refetch();
    },
  };
}

function findOldestRead(times: readonly number[]): number {
  return times.length === 0 ? 0 : Math.min(...times);
}
