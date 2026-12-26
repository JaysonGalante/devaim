import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef } from 'vue';
import type { ProjectFolder } from '#shared/contract';
import { type FolderOption, type TreeItem, findParentId, listFolderOptions } from '../domain/project-tree.ts';
import { useRevealFolder } from './collapsed-folders.ts';
import { PROJECT_GATEWAY } from './ports.ts';
import { createFolder, foldersQuery, projectsQuery, updateFolder } from './queries.ts';
import { useMoveItem } from './use-tree-changes.ts';

export interface DialogSave<Value> {
  readonly isSaving: Readonly<Ref<boolean>>;
  // Why the last save failed, until the next one starts. failures counts them, so that a screen reader says each one, even
  // in the same words.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  // Ignored while another save runs.
  readonly save: (value: Value) => Promise<void>;
}

// What the dialog of the name of a folder does: it creates a folder in another one, null being outside every folder, or it
// renames one.
export type FolderNaming =
  | { readonly kind: 'create'; readonly parentId: string | null }
  | { readonly kind: 'rename'; readonly folder: ProjectFolder };

export function useFolderNaming(naming: FolderNaming, { onSaved }: { onSaved: () => void }): DialogSave<string> {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const data = { queryClient: useQueryClient(), projects };
  const revealFolder = useRevealFolder();
  return useDialogSave(async (name) => {
    if (naming.kind === 'rename') {
      await updateFolder(data, naming.folder.id, { name });
      return;
    }
    await createFolder(data, { name, parentId: naming.parentId });
    revealFolder(naming.parentId);
  }, onSaved);
}

export interface FolderChoice extends DialogSave<string> {
  // The folders that the item can go in, and the one that holds it. An empty string is no folder.
  readonly options: Readonly<Ref<readonly FolderOption[]>>;
  readonly currentFolderId: string;
}

export function useFolderChoice(item: TreeItem, { onSaved }: { onSaved: () => void }): FolderChoice {
  const gateway = inject(PROJECT_GATEWAY);
  if (!gateway) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const { data: projects } = useQuery(projectsQuery(gateway));
  const { data: folders } = useQuery(foldersQuery(gateway));
  const moveItem = useMoveItem();
  const options = computed(() => listFolderOptions(folders.value ?? [], item));
  const parentId = findParentId(item, { projects: projects.value ?? [], folders: folders.value ?? [] });
  return {
    options,
    // A project whose folder is gone shows outside every folder.
    currentFolderId: options.value.find(({ value }) => value === parentId)?.value ?? '',
    ...useDialogSave((folderId) => moveItem(item, folderId || null), onSaved),
  };
}

function useDialogSave<Value>(change: (value: Value) => Promise<void>, onSaved: () => void): DialogSave<Value> {
  const isSaving = shallowRef(false);
  const error = shallowRef<unknown>(null);
  const failures = shallowRef(0);
  return {
    isSaving,
    error,
    failures,
    save: async (value) => {
      if (isSaving.value) return;
      isSaving.value = true;
      error.value = null;
      try {
        await change(value);
        onSaved();
      } catch (failure) {
        error.value = failure;
        failures.value += 1;
      } finally {
        isSaving.value = false;
      }
    },
  };
}
