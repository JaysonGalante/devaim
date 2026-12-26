import type { Project, ProjectFolder } from '#shared/contract';
import { type FolderTree, buildFolderTree, collectDescendantIds, listFolderChoices } from '#shared/folder-tree.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';

// A row of the sidebar, which the user can move to another folder.
export interface TreeItem {
  readonly kind: 'project' | 'folder';
  readonly id: string;
}

export interface ProjectsAndFolders {
  readonly projects: readonly Project[];
  readonly folders: readonly ProjectFolder[];
}

export interface FolderOption {
  // The id of the folder, or an empty string for no folder.
  readonly value: string;
  readonly label: Text;
}

const DEPTH_INDENT = '\u2003';

export function buildProjectTree({ projects, folders }: ProjectsAndFolders): FolderTree {
  return buildFolderTree(folders, projects);
}

export function containsProject(level: FolderTree, projectId: string): boolean {
  return level.projects.some(({ id }) => id === projectId) || level.folders.some((node) => containsProject(node, projectId));
}

// The folders that nothing can enter or leave, as devaim is deleting them, or a folder around them.
export function listBusyFolderIds(folders: readonly ProjectFolder[], deletingIds: ReadonlySet<string>): ReadonlySet<string> {
  return new Set([...deletingIds].flatMap((id) => [id, ...collectDescendantIds(folders, id)]));
}

export function findParentId({ kind, id }: TreeItem, { projects, folders }: ProjectsAndFolders): string | null {
  if (kind === 'project') return projects.find((project) => project.id === id)?.folderId ?? null;
  return folders.find((folder) => folder.id === id)?.parentId ?? null;
}

// Where the item can move, null being outside every folder: anywhere but where it is, a folder being deleted, and, for a
// folder, itself and what is inside.
export function listDestinationIds(
  item: TreeItem,
  { projects, folders }: ProjectsAndFolders,
  busyFolderIds: ReadonlySet<string>,
): ReadonlySet<string | null> {
  const refusedIds = new Set<string | null>([
    findParentId(item, { projects, folders }),
    ...busyFolderIds,
    ...listOwnFolderIds(item, folders),
  ]);
  return new Set([null, ...folders.map(({ id }) => id)].filter((id) => !refusedIds.has(id)));
}

// The choices of a list of folders, indented as the sidebar nests them, without those that the item cannot enter.
export function listFolderOptions(folders: readonly ProjectFolder[], item: TreeItem | null = null): FolderOption[] {
  const excludedIds = item ? listOwnFolderIds(item, folders) : [];
  const choices = listFolderChoices(folders).filter(({ folder }) => !excludedIds.includes(folder.id));
  return [
    { value: '', label: text('projects.folders.noFolder') },
    ...choices.map(({ folder, depth }) => ({ value: folder.id, label: rawText(`${DEPTH_INDENT.repeat(depth)}${folder.name}`) })),
  ];
}

// The rows the user sees, from top to bottom: what a folded folder holds is left out.
export function listVisibleItems(level: FolderTree, collapsedIds: ReadonlySet<string>): TreeItem[] {
  return [
    ...level.folders.flatMap((node): TreeItem[] => [
      { kind: 'folder', id: node.folder.id },
      ...(collapsedIds.has(node.folder.id) ? [] : listVisibleItems(node, collapsedIds)),
    ]),
    ...level.projects.map(({ id }): TreeItem => ({ kind: 'project', id })),
  ];
}

// The row that takes the place of one that left the list: the first one after it that is still there, or else the last
// one before it. The row itself when it did not leave, and null once the list is empty.
export function chooseItemAfterRemoval(
  removed: TreeItem,
  { before, after }: { before: readonly TreeItem[]; after: readonly TreeItem[] },
): TreeItem | null {
  const index = before.findIndex(({ id }) => id === removed.id);
  const isLeft = (item: TreeItem) => after.some(({ id }) => id === item.id);
  return before.slice(Math.max(index, 0)).find(isLeft) ?? before.slice(0, Math.max(index, 0)).findLast(isLeft) ?? null;
}

function listOwnFolderIds({ kind, id }: TreeItem, folders: readonly ProjectFolder[]): string[] {
  return kind === 'folder' ? [id, ...collectDescendantIds(folders, id)] : [];
}
