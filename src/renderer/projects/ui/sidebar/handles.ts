import type { TreeItem } from '../../domain/project-tree.ts';

// What the sidebar asks of its list through its template ref: to give the focus to a row, when it is in sight.
export interface ProjectTreeHandle {
  focusItem(item: TreeItem): void;
}

// What the view of the sidebar asks of it: to give the focus to a row, or to its New folder button for null, as the list is
// then empty.
export interface ProjectSidebarHandle {
  focusItem(item: TreeItem | null): void;
}
