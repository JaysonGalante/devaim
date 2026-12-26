import type { ProjectFolder } from '#shared/contract';
import type { TreeItem } from '../../domain/project-tree.ts';

// What the user asks for on a row of the sidebar. The rows are nested as deep as the folders: one event carries them all,
// from level to level.
export type TreeAction =
  | { readonly kind: 'open-project'; readonly projectId: string }
  | { readonly kind: 'toggle-folder'; readonly folderId: string }
  | { readonly kind: 'create-project'; readonly folderId: string }
  | { readonly kind: 'create-folder'; readonly parentId: string }
  | { readonly kind: 'rename-folder'; readonly folder: ProjectFolder }
  | { readonly kind: 'delete-folder'; readonly folder: ProjectFolder }
  | { readonly kind: 'choose-destination'; readonly item: TreeItem };

// What the rows show, the same at each level.
export interface TreeState {
  readonly collapsedIds: ReadonlySet<string>;
  // The folders that devaim is deleting, and those with every folder inside.
  readonly deletingIds: ReadonlySet<string>;
  readonly busyIds: ReadonlySet<string>;
  readonly selectedProjectId: string | null;
}

// The key of the control that the user reaches first in a row, by which the sidebar gives it the focus.
export function buildRowFocusKey({ kind, id }: TreeItem): string {
  return `${kind}:${id}`;
}

// The key of the menu button of a row. A dialog that the menu opened gives the focus back to the button with this key, as
// the row is drawn again when it moves to another folder.
export function buildMenuFocusKey(item: TreeItem): string {
  return `menu:${buildRowFocusKey(item)}`;
}
