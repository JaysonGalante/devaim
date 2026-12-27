import type { SettingsStore } from '#main/settings/application/ports.ts';
import { findRepository } from '#main/settings/domain/repositories.ts';
import type { BranchPullRequest, Project, RepositoryPullRequests } from '#shared/contract';
import { listProjectPullRequests } from '../domain/pull-request-stack.ts';
import { type CurrentBranchGateway, listCurrentBranches } from './project-branches.ts';

// Branches of a repository, and the repositories that they can be on: that one, or a fork.
export interface BranchesOnGithub {
  repo: string;
  headRepos: string[];
  branches: string[];
}

// Each list has the newest first.
export interface FoundPullRequests {
  // Those of the branches, in any state.
  ofBranches: BranchPullRequest[];
  // Those that the user has open in the repository, whatever their branch.
  mine: BranchPullRequest[];
}

export interface ProjectPullRequestGateway {
  findPullRequests(branches: BranchesOnGithub): Promise<FoundPullRequests>;
}

export interface LastPullRequestGateway {
  // The last ones of each branch only, in any state: a light read, for many branches again and again.
  findLastPullRequests(branches: BranchesOnGithub): Promise<BranchPullRequest[]>;
}

export interface PullRequestsDependencies {
  settings: Pick<SettingsStore, 'fetch'>;
  git: CurrentBranchGateway;
  github: {
    isInstalled(): boolean;
    fetchRepoName(repoPath: string): Promise<string | null>;
    listRemoteRepos(repoPath: string): Promise<string[]>;
  };
  githubPullRequests: ProjectPullRequestGateway;
}

// The pull requests of a project, for each of its repositories that is on GitHub: those of its branches, in any state, and the
// open ones of the user that are in a stack with them. None without the GitHub CLI.
export async function fetchPullRequests(dependencies: PullRequestsDependencies, project: Project): Promise<RepositoryPullRequests[]> {
  if (!dependencies.github.isInstalled()) return [];
  const branches = await listCurrentBranches(dependencies.git, project, dependencies.settings.fetch());
  const repositoryIds = [...new Set(branches.map(({ repositoryId }) => repositoryId))];
  const read = await Promise.all(
    repositoryIds.map((repositoryId) => {
      const names = branches.filter((entry) => entry.repositoryId === repositoryId).map(({ branch }) => branch);
      return fetchStackPullRequests(dependencies, repositoryId, [...new Set(names)]);
    }),
  );
  return read.filter((repository) => repository !== null);
}

// The name of a repository on GitHub, with those that its branches can be on. Null when it is not there.
export async function locateOnGithub(
  github: Pick<PullRequestsDependencies['github'], 'fetchRepoName' | 'listRemoteRepos'>,
  repositoryPath: string,
): Promise<Pick<BranchesOnGithub, 'repo' | 'headRepos'> | null> {
  const repo = await github.fetchRepoName(repositoryPath);
  return repo === null ? null : { repo, headRepos: await github.listRemoteRepos(repositoryPath) };
}

// Null when the repository is not on GitHub.
async function fetchStackPullRequests(
  { settings, github, githubPullRequests }: PullRequestsDependencies,
  repositoryId: string,
  branches: string[],
): Promise<RepositoryPullRequests | null> {
  const { path: repositoryPath, baseBranch } = findRepository(settings.fetch(), repositoryId);
  const place = await locateOnGithub(github, repositoryPath);
  if (place === null) return null;
  const found = await githubPullRequests.findPullRequests({ ...place, branches });
  return { repositoryId, pullRequests: listProjectPullRequests(found, { branches, baseBranch }) };
}
