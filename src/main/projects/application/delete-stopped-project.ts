import type { SettingsStore } from '#main/settings/application/ports.ts';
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
      repoPath: dependencies.settings.fetch().repoPath,
      worktreePath: project.worktreePath,
      isForced,
    });
  } catch (error) {
    dependencies.devaimWatcher.watch(project);
    throw error;
  }
  dependencies.projects.remove(project.id);
}
