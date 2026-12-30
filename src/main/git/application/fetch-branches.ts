import { listAllProjectBranches } from '#main/projects/domain/tracked-branches.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import { findRepository } from '#main/settings/domain/repositories.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { Project, ProjectBranch } from '#shared/contract';
import { type BranchHistory, findBranchBelow } from '../domain/branch-below.ts';
import { type CurrentBranchGateway, listCurrentBranches, nameRepository } from './project-branches.ts';

export interface BranchHistoryGateway {
  // The commits of a branch since its base branch, the last one first.
  fetchHistory(worktreePath: string, branch: { branch: string; baseBranch: string }): Promise<Pick<BranchHistory, 'commits' | 'moves'>>;
  countUncommittedFiles(worktreePath: string): Promise<number>;
}

export interface BranchesDependencies {
  settings: Pick<SettingsStore, 'fetch'>;
  git: CurrentBranchGateway;
  gitBranches: BranchHistoryGateway;
  system: Pick<SystemGateway, 'fileExists'>;
}

// The branches of a project, its own first, with their commits and the branch that each one is stacked on.
export async function fetchProjectBranches(dependencies: BranchesDependencies, project: Project): Promise<ProjectBranch[]> {
  const { settings, git, gitBranches, system } = dependencies;
  const currentSettings = settings.fetch();
  const entries = await listCurrentBranches(git, project, currentSettings);
  const histories = await Promise.all(
    entries.map(async ({ branch, worktreePath, repositoryId, checkedOutBranch }) => {
      const { baseBranch, path: repositoryPath } = findRepository(currentSettings, repositoryId);
      const isGone = !system.fileExists(worktreePath);
      const { commits, moves } = isGone ? { commits: [], moves: [] } : await gitBranches.fetchHistory(worktreePath, { branch, baseBranch });
      return {
        worktreePath,
        name: branch,
        checkedOutBranch,
        repositoryId,
        repositoryName: nameRepository(repositoryPath),
        baseBranch,
        isGone,
        commits,
        moves,
      };
    }),
  );
  // A project can work on the base branch of its repository. It is stacked on none, whatever was merged there, nor any on it.
  const stackable = histories.filter(({ name, baseBranch }) => name !== baseBranch);
  return histories.map((history) => {
    const { commits, moves: _, checkedOutBranch, ...branch } = history;
    return {
      ...branch,
      // The recorded name is useful for display, but does not identify a detached worktree's changes.
      name: branch.isGone ? branch.name : (checkedOutBranch ?? ''),
      commits: commits.filter(({ parents }) => parents.length < 2).map(({ hash, committedAt }) => ({ hash, committedAt })),
      stackedOn: (stackable.includes(history) ? findBranchBelow(history, stackable) : null)?.worktreePath ?? null,
    };
  });
}

// How many files are not committed yet in each worktree of a project, by its path. Without the worktrees that git cannot read.
export async function countUncommittedFiles(
  { settings, gitBranches }: Pick<BranchesDependencies, 'settings' | 'gitBranches'>,
  project: Project,
): Promise<Record<string, number>> {
  const counts = await Promise.all(
    listAllProjectBranches(project, settings.fetch()).map(async ({ worktreePath }) => {
      const count = await gitBranches.countUncommittedFiles(worktreePath).catch(() => null);
      return count === null ? [] : [[worktreePath, count] as const];
    }),
  );
  return Object.fromEntries(counts.flat());
}
