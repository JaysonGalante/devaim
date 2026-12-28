import { findProjectBranch } from '#main/projects/domain/tracked-branches.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import { findRepository } from '#main/settings/domain/repositories.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { BranchChanges, ChangedFile, ChangesPlace, DiffOfFile, DiffScope, Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

// The commits to compare: those of a branch, from where it left the branch below it in its stack, while git knows it, or else the
// base branch of its repository. Without a headHash, the branch is the one of the worktree.
export interface ComparedCommits {
  baseBranch: string;
  stackedOn?: ChangesPlace['stackedOn'];
  headHash?: string;
}

export interface ChangesGateway {
  fetchChanges(folder: string, compared: ComparedCommits): Promise<BranchChanges>;
  fetchDiff(folder: string, file: ChangedFile, scope: DiffScope, compared: ComparedCommits): Promise<DiffOfFile>;
}

export interface ChangesDependencies {
  settings: Pick<SettingsStore, 'fetch'>;
  gitChanges: ChangesGateway;
  system: Pick<SystemGateway, 'fileExists'>;
}

// What changed in a worktree of a project, its own or that of a branch it tracks: the files not committed yet, and what
// the commits of the branch change. A pull request outside the project has its commits only.
export async function fetchProjectChanges(
  dependencies: ChangesDependencies,
  project: Project,
  place?: ChangesPlace,
): Promise<BranchChanges> {
  const { folder, compared } = findPlace(dependencies, project, place);
  return dependencies.gitChanges.fetchChanges(folder, compared);
}

export async function fetchProjectDiff(
  dependencies: ChangesDependencies,
  project: Project,
  { file, scope, place }: { file: ChangedFile; scope: DiffScope; place?: ChangesPlace },
): Promise<DiffOfFile> {
  const { folder, compared } = findPlace(dependencies, project, place);
  return dependencies.gitChanges.fetchDiff(folder, file, scope, compared);
}

function findPlace(
  { settings, system }: ChangesDependencies,
  project: Project,
  { worktreePath, outside, stackedOn }: ChangesPlace = {},
): { folder: string; compared: ComparedCommits } {
  const currentSettings = settings.fetch();
  if (outside) {
    const { path: folder, baseBranch } = findRepository(currentSettings, outside.repositoryId);
    return { folder, compared: { baseBranch, stackedOn, headHash: outside.headHash } };
  }
  const branch = findProjectBranch(project, currentSettings, worktreePath);
  if (!system.fileExists(branch.worktreePath)) {
    throw new UserFacingError('errors.projects.worktreeGone', { folder: branch.worktreePath });
  }
  const { baseBranch } = findRepository(currentSettings, branch.repositoryId);
  return { folder: branch.worktreePath, compared: { baseBranch, stackedOn } };
}
