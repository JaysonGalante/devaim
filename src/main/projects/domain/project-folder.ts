import type { FolderDraft, ProjectFolder } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { collectDescendantIds } from '#shared/folder-tree.ts';

const MAX_NAME_LENGTH = 60;

export function buildFolder(draft: FolderDraft, { id, createdAt }: { id: string; createdAt: string }): ProjectFolder {
  return { id, name: buildFolderName(draft.name), parentId: draft.parentId, createdAt };
}

export function buildFolderName(name: string): string {
  const trimmedName = name.trim();
  if (!trimmedName) throw new UserFacingError('Give the folder a name.');
  if (trimmedName.length > MAX_NAME_LENGTH)
    throw new UserFacingError('Keep the folder name under {max} characters.', { max: MAX_NAME_LENGTH });
  return trimmedName;
}

export function assertFolderMove(folders: ProjectFolder[], folderId: string, parentId: string | null): void {
  if (parentId === null) return;
  if (parentId === folderId || collectDescendantIds(folders, folderId).includes(parentId)) {
    throw new UserFacingError('A folder cannot go inside itself or one of its subfolders.');
  }
}

export function listFolderIdsDeepestFirst(folders: ProjectFolder[], folderId: string): string[] {
  return listLevelsDeepestFirst(folders, [folderId]).flat();
}

function listLevelsDeepestFirst(folders: ProjectFolder[], levelIds: string[]): string[][] {
  if (levelIds.length === 0) return [];
  const childIds = folders.filter((folder) => folder.parentId !== null && levelIds.includes(folder.parentId)).map((folder) => folder.id);
  return [...listLevelsDeepestFirst(folders, childIds), levelIds];
}
