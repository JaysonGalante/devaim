import type { SettingsStore } from '#main/settings/application/ports.ts';
import { findProjectRepository } from '#main/settings/domain/repositories.ts';
import type { Project } from '#shared/contract';
import type { DevaimFileWatcher, ProjectRepository, WorktreeGateway } from './ports.ts';

export interface StoppedProjectDeletionDependencies {
  settings: Pick<SettingsStore, 'fetch'>;
  projects: ProjectRepository;
  devaimWatcher: DevaimFileWatcher;
  worktrees: WorktreeGateway;
}

export async function deleteStoppedProject(
  dependencies: StoppedProjectDeletionDependencies,
  project: Project,
  { isForced }: { isForced: boolean },
): Promise<void> {
  dependencies.devaimWatcher.unwatch(project.id);
  try {
    await dependencies.worktrees.deleteWorktree({
      repoPath: findProjectRepository(dependencies.settings.fetch(), project).path,
      worktreePath: project.worktreePath,
      isForced,
    });
  } catch (error) {
    dependencies.devaimWatcher.watch(project);
    throw error;
  }
  dependencies.projects.remove(project.id);
}
