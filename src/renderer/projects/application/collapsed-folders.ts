import { useQueryClient } from '@tanstack/vue-query';
import { defineStore } from 'pinia';
import { computed, inject, shallowRef } from 'vue';
import { WINDOW_PREFERENCES } from '#renderer/desktop/index.ts';
import { listFolderPathIds } from '#shared/folder-tree.ts';
import { PROJECT_GATEWAY } from './ports.ts';
import { foldersQuery } from './queries.ts';

const PREFERENCE_KEY = 'collapsedFolders';

// The folders that the user folded in the sidebar, which this computer remembers.
export const useCollapsedFolders = defineStore('collapsedFolders', () => {
  const preferences = inject(WINDOW_PREFERENCES);
  if (!preferences) throw new Error('The window preferences are not provided: createRendererApp() provides them.');
  const ids = shallowRef<ReadonlySet<string>>(new Set(parseIds(preferences.read(PREFERENCE_KEY))));

  function keep(next: ReadonlySet<string>): void {
    ids.value = next;
    preferences?.write(PREFERENCE_KEY, JSON.stringify([...next]));
  }

  return {
    ids: computed(() => ids.value),
    toggle: (folderId: string) => {
      const next = new Set(ids.value);
      if (!next.delete(folderId)) next.add(folderId);
      keep(next);
    },
    collapse: (folderIds: readonly string[]) => {
      keep(new Set([...ids.value, ...folderIds]));
    },
    expand: (folderIds: readonly string[]) => {
      keep(new Set([...ids.value].filter((id) => !folderIds.includes(id))));
    },
    expandAll: () => {
      keep(new Set());
    },
  };
});

// Unfolds a folder and those around it, such as to show what has just been put in it. Null is outside every folder.
export function useRevealFolder(): (folderId: string | null) => void {
  const projects = inject(PROJECT_GATEWAY);
  if (!projects) throw new Error('The projects gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const collapsedFolders = useCollapsedFolders();
  return (folderId) => {
    collapsedFolders.expand(listFolderPathIds(queryClient.getQueryData(foldersQuery(projects).queryKey) ?? [], folderId));
  };
}

// What this computer kept can come from another version of devaim, or be damaged: the folders then show unfolded.
function parseIds(stored: string | null): string[] {
  if (stored === null) return [];
  try {
    const ids: unknown = JSON.parse(stored);
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
