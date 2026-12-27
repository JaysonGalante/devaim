import { findProjectBranch } from '#main/projects/domain/tracked-branches.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import { findRepository } from '#main/settings/domain/repositories.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { BranchChanges, ChangedFile, DiffScope, Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

export interface ChangesGateway {
  fetchChanges(worktreePath: string, baseBranch: string): Promise<BranchChanges>;
  fetchDiff(worktreePath: string, file: ChangedFile, scope: DiffScope, baseBranch: string): Promise<string>;
}

export interface ChangesDependencies {
  settings: Pick<SettingsStore, 'fetch'>;
  gitChanges: ChangesGateway;
  system: Pick<SystemGateway, 'fileExists'>;
}

// What changed in a worktree of a project, its own or that of a branch it tracks: the files not committed yet, and what
// the commits of the branch change against the base branch of its repository.
export async function fetchProjectChanges(
  dependencies: ChangesDependencies,
  project: Project,
  worktreePath?: string,
): Promise<BranchChanges> {
  const branch = findBranch(dependencies, project, worktreePath);
  return dependencies.gitChanges.fetchChanges(branch.worktreePath, branch.baseBranch);
}

export async function fetchProjectDiff(
  dependencies: ChangesDependencies,
  project: Project,
  { file, scope, worktreePath }: { file: ChangedFile; scope: DiffScope; worktreePath?: string },
): Promise<string> {
  const branch = findBranch(dependencies, project, worktreePath);
  return dependencies.gitChanges.fetchDiff(branch.worktreePath, file, scope, branch.baseBranch);
}

function findBranch(
  { settings, system }: ChangesDependencies,
  project: Project,
  worktreePath?: string,
): { worktreePath: string; baseBranch: string } {
  const currentSettings = settings.fetch();
  const branch = findProjectBranch(project, currentSettings, worktreePath);
  if (!system.fileExists(branch.worktreePath)) {
    throw new UserFacingError('errors.projects.worktreeGone', { folder: branch.worktreePath });
  }
  return { worktreePath: branch.worktreePath, baseBranch: findRepository(currentSettings, branch.repositoryId).baseBranch };
}
