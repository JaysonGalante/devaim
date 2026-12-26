import { useQueryClient } from '@tanstack/vue-query';
import { type Ref, inject, shallowRef } from 'vue';
import type { DeletionProblem } from '../domain/folder-deletion.ts';
import type { TreeItem } from '../domain/project-tree.ts';
import { useRevealFolder } from './collapsed-folders.ts';
import { PROJECT_GATEWAY } from './ports.ts';
import { deleteFolder, updateFolder, updateProject } from './queries.ts';

export interface FolderDeletionResult {
  // The projects that the folder took with it. None when the user did not confirm.
  readonly removedProjectIds: readonly string[];
  readonly problem: DeletionProblem | null;
}

export interface TreeChanges {
  readonly deletingFolderIds: Readonly<Ref<ReadonlySet<string>>>;
  readonly deleteFolder: (folderId: string) => Promise<FolderDeletionResult>;
  // Moves an item that the user dropped on a folder, null being outside every folder.
  readonly dropItem: (item: TreeItem, folderId: string | null) => Promise<void>;
  // Why the last drop failed, until the next one. failures counts them, so that a screen reader says each one, even in the
  // same words.
  readonly dropError: Readonly<Ref<unknown>>;
  readonly dropFailures: Readonly<Ref<number>>;
}

// What the user changes in the sidebar itself, without a form.
export function useTreeChanges(): TreeChanges {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const data = { queryClient: useQueryClient(), projects };
  const moveItem = useMoveItem();
  const deletingFolderIds = shallowRef<ReadonlySet<string>>(new Set());
  const dropError = shallowRef<unknown>(null);
  const dropFailures = shallowRef(0);

  function markDeleting(folderId: string, isDeleting: boolean): void {
    const next = new Set(deletingFolderIds.value);
    if (isDeleting) next.add(folderId);
    else next.delete(folderId);
    deletingFolderIds.value = next;
  }

  return {
    deletingFolderIds,
    deleteFolder: async (folderId) => {
      markDeleting(folderId, true);
      try {
        const { deletion, removedProjectIds } = await deleteFolder(data, folderId);
        const failures = deletion?.failures ?? [];
        return { removedProjectIds, problem: failures.length > 0 ? { kind: 'projects-left', failures } : null };
      } catch (error) {
        return { removedProjectIds: [], problem: { kind: 'failed', error } };
      } finally {
        markDeleting(folderId, false);
      }
    },
    dropItem: async (item, folderId) => {
      dropError.value = null;
      try {
        await moveItem(item, folderId);
      } catch (error) {
        dropError.value = error;
        dropFailures.value += 1;
      }
    },
    dropError,
    dropFailures,
  };
}

// Moves a project or a folder to another folder, then unfolds that one, so that the user sees where it went.
export function useMoveItem(): (item: TreeItem, folderId: string | null) => Promise<void> {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const data = { queryClient: useQueryClient(), projects };
  const revealFolder = useRevealFolder();
  return async ({ kind, id }, folderId) => {
    if (kind === 'project') await updateProject(data, id, { folderId });
    else await updateFolder(data, id, { parentId: folderId });
    revealFolder(folderId);
  };
}
