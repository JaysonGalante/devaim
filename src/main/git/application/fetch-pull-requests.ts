import { findProjectBranch } from '#main/projects/domain/tracked-branches.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import { findRepository } from '#main/settings/domain/repositories.ts';
import type { BranchPullRequest, Project } from '#shared/contract';

// A branch, the repository of its project, and the repositories that the branch can be on: that one, or a fork.
export interface BranchOnGithub {
  repo: string;
  headRepos: string[];
  branch: string;
}

export interface BranchPullRequestGateway {
  listBranchPullRequests(branch: BranchOnGithub): Promise<BranchPullRequest[]>;
}

export interface PullRequestsDependencies {
  settings: Pick<SettingsStore, 'fetch'>;
  git: { fetchCurrentBranch(worktreePath: string): Promise<string | null> };
  github: {
    isInstalled(): boolean;
    fetchRepoName(repoPath: string): Promise<string | null>;
    listRemoteRepos(repoPath: string): Promise<string[]>;
  };
  githubPullRequests: BranchPullRequestGateway;
}

// The pull requests of the branch of a worktree of the project, in any state, the newest first. Null when there is none to
// look for: the repository is not on GitHub, or this computer has no GitHub CLI.
export async function fetchPullRequests(
  { settings, git, github, githubPullRequests }: PullRequestsDependencies,
  project: Project,
  worktreePath?: string,
): Promise<BranchPullRequest[] | null> {
  const currentSettings = settings.fetch();
  const tracked = findProjectBranch(project, currentSettings, worktreePath);
  if (!github.isInstalled()) return null;
  const repoPath = findRepository(currentSettings, tracked.repositoryId).path;
  const repo = await github.fetchRepoName(repoPath);
  if (repo === null) return null;
  // The agent can rename its branch, or go to another one, and the changes are those of the worktree.
  const branch = (await git.fetchCurrentBranch(tracked.worktreePath)) ?? tracked.branch;
  return githubPullRequests.listBranchPullRequests({ repo, headRepos: await github.listRemoteRepos(repoPath), branch });
}
