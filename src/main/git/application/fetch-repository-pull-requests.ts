import type { ProjectRepository } from '#main/projects/application/ports.ts';
import { listAllProjectBranches } from '#main/projects/domain/tracked-branches.ts';
import { findRepository } from '#main/settings/domain/repositories.ts';
import type { RepositoryPullRequests } from '#shared/contract';
import { type LastPullRequestGateway, type PullRequestsDependencies, locateOnGithub } from './fetch-pull-requests.ts';
import { nameCurrentBranches } from './project-branches.ts';

export interface RepositoryPullRequestsDependencies extends Pick<PullRequestsDependencies, 'settings' | 'git' | 'github'> {
  projects: Pick<ProjectRepository, 'fetchAll'>;
  githubPullRequests: LastPullRequestGateway;
}

// The last pull requests of the branches that the projects have in a repository, read all at once. Null when the repository is not
// on GitHub, or without the GitHub CLI.
export async function fetchRepositoryPullRequests(
  { projects, settings, git, github, githubPullRequests }: RepositoryPullRequestsDependencies,
  repositoryId: string,
): Promise<RepositoryPullRequests | null> {
  if (!github.isInstalled()) return null;
  const currentSettings = settings.fetch();
  const place = await locateOnGithub(github, findRepository(currentSettings, repositoryId).path);
  if (place === null) return null;
  const entries = projects
    .fetchAll()
    .flatMap((project) => listAllProjectBranches(project, currentSettings))
    .filter((entry) => entry.repositoryId === repositoryId);
  const branches = [...new Set((await nameCurrentBranches(git, entries)).map(({ branch }) => branch))];
  return { repositoryId, pullRequests: await githubPullRequests.findLastPullRequests({ ...place, branches }) };
}
