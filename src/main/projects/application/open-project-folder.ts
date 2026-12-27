import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import { UserFacingError } from '#shared/errors.ts';
import type { ProjectRepository } from './ports.ts';

interface OpenFolderDependencies {
  projects: Pick<ProjectRepository, 'fetch'>;
  system: Pick<SystemGateway, 'fileExists'>;
  // Gives the error of the system, or an empty string.
  openPath(folder: string): Promise<string>;
}

// Shows the worktree of a project in the file manager. On Linux, Electron gives no error for a folder that is gone.
export async function openProjectFolder({ projects, system, openPath }: OpenFolderDependencies, projectId: string): Promise<void> {
  const folder = projects.fetch(projectId).worktreePath;
  if (!system.fileExists(folder)) throw new UserFacingError('errors.projects.worktreeGone', { folder });
  const message = await openPath(folder);
  if (message) throw new UserFacingError('errors.projects.folderNotOpened', { folder, message });
}
