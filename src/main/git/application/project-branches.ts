import path from 'node:path';
import { type ProjectBranchEntry, listAllProjectBranches } from '#main/projects/domain/tracked-branches.ts';
import type { Project, Settings } from '#shared/contract';

export interface CurrentBranchGateway {
  fetchCurrentBranch(worktreePath: string): Promise<string | null>;
}

// The branches of a project, each under the name that its worktree has now: the agent can rename its branch, or go to another
// one, and the changes are those of the worktree.
export function listCurrentBranches(
  git: CurrentBranchGateway,
  project: Project,
  settings: Pick<Settings, 'repositories' | 'defaultRepositoryId'>,
): Promise<ProjectBranchEntry[]> {
  return nameCurrentBranches(git, listAllProjectBranches(project, settings));
}

// The same branches, such as those of several projects, each under the name that its worktree has now.
export function nameCurrentBranches(git: CurrentBranchGateway, entries: readonly ProjectBranchEntry[]): Promise<ProjectBranchEntry[]> {
  return Promise.all(
    entries.map(async (entry) => ({ ...entry, branch: (await git.fetchCurrentBranch(entry.worktreePath)) ?? entry.branch })),
  );
}

// The folder of a repository, which names it.
export function nameRepository(repositoryPath: string): string {
  return path.basename(repositoryPath.replace(/[/\\]+$/, '')) || repositoryPath;
}
