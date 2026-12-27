import { type FolderOpener, openFolder } from '#main/shared/infrastructure/open-folder.ts';
import type { ProjectRepository } from './ports.ts';

interface OpenFolderDependencies extends FolderOpener {
  projects: Pick<ProjectRepository, 'fetch'>;
}

// Shows the worktree of a project in the file manager.
export async function openProjectFolder(dependencies: OpenFolderDependencies, projectId: string): Promise<void> {
  await openFolder(dependencies, dependencies.projects.fetch(projectId).worktreePath, 'errors.projects.worktreeGone');
}
