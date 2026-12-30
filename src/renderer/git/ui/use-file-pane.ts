import { type Ref, computed, shallowRef } from 'vue';
import type { ChangedFile } from '#shared/contract';
import {
  type FileLayout,
  type FolderEntry,
  type TreeRow,
  buildFileTree,
  listFileEntries,
  listFolders,
  listTreeRows,
} from '../domain/changed-file-tree.ts';
import type { FileGroup } from '../domain/changes-views.ts';

export interface ShownFileGroup {
  readonly group: FileGroup;
  readonly key: string;
  readonly rows: readonly TreeRow[];
}

export function useFilePane(
  groups: () => readonly FileGroup[],
  commentCounts: () => ReadonlyMap<ChangedFile, number>,
  branchKey: () => string,
  layout: Readonly<Ref<FileLayout>>,
) {
  const folded = shallowRef<ReadonlySet<string>>(new Set());
  const trees = computed(() =>
    groups().map((group) => {
      const key = JSON.stringify([branchKey(), group.id, group.scope.kind === 'commit' ? group.scope.hash : null]);
      const files = listFileEntries(group.files, commentCounts());
      return { group, key, files, tree: buildFileTree(files) };
    }),
  );
  const shown = computed<readonly ShownFileGroup[]>(() =>
    trees.value.map(({ group, key, files, tree }) => ({
      group,
      key,
      rows: listTreeRows(layout.value === 'tree' ? tree : files, (folder) => folded.value.has(folderKey(key, folder))),
    })),
  );
  const folderKeys = computed(() => trees.value.flatMap(({ key, tree }) => listFolders(tree).map((folder) => folderKey(key, folder))));
  const hasFolders = computed(() => folderKeys.value.length > 0);
  const hasExpanded = computed(() => shown.value.some(({ rows }) => rows.some(({ isExpanded }) => isExpanded)));

  function toggle(key: string, folder: FolderEntry): void {
    const id = folderKey(key, folder);
    const next = new Set(folded.value);
    if (!next.delete(id)) next.add(id);
    folded.value = next;
  }

  function toggleAll(): void {
    const next = new Set(folded.value);
    for (const key of folderKeys.value) {
      if (hasExpanded.value) next.add(key);
      else next.delete(key);
    }
    folded.value = next;
  }
  return { shown, hasFolders, hasExpanded, toggle, toggleAll };
}

function folderKey(groupKey: string, { key }: FolderEntry): string {
  return `${groupKey}${key}`;
}
