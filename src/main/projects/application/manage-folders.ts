import crypto from 'node:crypto';
import type { FolderChanges, FolderDraft, ProjectFolder, ProjectsAndFolders } from '../../../shared/contract/projects.ts';
import { text } from '../../../shared/errors.ts';
import type { Confirmation } from '../../shared/infrastructure/confirmation-dialog.ts';
import { assertFolderMove, buildFolder, buildFolderName } from '../domain/project-folder.ts';
import type { FolderRepository, ProjectRepository } from './ports.ts';

interface FolderDependencies {
  folders: FolderRepository;
  projects: ProjectRepository;
  confirmation: Confirmation;
}

export function createFolder(dependencies: Pick<FolderDependencies, 'folders'>, draft: FolderDraft): ProjectFolder {
  assertFolderExists(dependencies, draft.parentId);
  const folder = buildFolder(draft, { id: crypto.randomUUID(), createdAt: new Date().toISOString() });
  dependencies.folders.insert(folder);
  return folder;
}

export function updateFolder(
  dependencies: Pick<FolderDependencies, 'folders'>,
  folderId: string,
  { name, parentId }: FolderChanges,
): ProjectFolder {
  if (parentId !== undefined) {
    assertFolderExists(dependencies, parentId);
    assertFolderMove(dependencies.folders.fetchAll(), folderId, parentId);
  }
  return dependencies.folders.update(folderId, {
    ...(name !== undefined && { name: buildFolderName(name) }),
    ...(parentId !== undefined && { parentId }),
  });
}

export async function deleteFolder(
  { folders, projects, confirmation }: FolderDependencies,
  folderId: string,
): Promise<ProjectsAndFolders | null> {
  const folder = folders.fetch(folderId);
  const isConfirmed = await confirmation.confirm({
    message: text('Delete the folder "{name}"?', { name: folder.name }),
    details: [text('Its projects and subfolders move up one level. No project or worktree is deleted.')],
    confirmLabel: text('Delete folder'),
  });
  if (!isConfirmed) return null;

  for (const child of folders.fetchAll()) if (child.parentId === folderId) folders.update(child.id, { parentId: folder.parentId });
  for (const project of projects.fetchAll()) if (project.folderId === folderId) projects.update(project.id, { folderId: folder.parentId });
  folders.remove(folderId);
  return { projects: projects.fetchAll(), folders: folders.fetchAll() };
}

export function assertFolderExists({ folders }: Pick<FolderDependencies, 'folders'>, folderId: string | null | undefined): void {
  if (folderId && !folders.has(folderId)) throw new Error(`No folder with id ${folderId}.`);
}
