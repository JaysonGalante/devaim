import { type Ref, computed, shallowRef, watch } from 'vue';
import type { ChangedFile } from '#shared/contract';
import {
  type FileLayout,
  type FolderEntry,
  type TreeRow,
  buildFileTree,
  filterFileTree,
  listFileEntries,
  listFolders,
  listTreeRows,
  matchFileEntries,
} from '../domain/changed-file-tree.ts';
import type { FileGroup } from '../domain/changes-views.ts';

export interface ShownFileGroup {
  readonly group: FileGroup;
  readonly key: string;
  readonly matchCount: number;
  readonly rows: readonly TreeRow[];
}

export function useFilePane(
  groups: () => readonly FileGroup[],
  commentCounts: () => ReadonlyMap<ChangedFile, number>,
  branchKey: () => string,
  layout: Readonly<Ref<FileLayout>>,
) {
  const query = shallowRef('');
  const search = computed(() => query.value.trim().toLowerCase());
  const folded = shallowRef<ReadonlySet<string>>(new Set());
  const foldedInSearch = shallowRef<ReadonlySet<string>>(new Set());
  watch(
    search,
    () => {
      foldedInSearch.value = new Set();
    },
    { flush: 'sync' },
  );
  const currentFolds = computed({
    get: () => (search.value ? foldedInSearch : folded).value,
    set: (next) => {
      (search.value ? foldedInSearch : folded).value = next;
    },
  });
  const trees = computed(() =>
    groups().map((group) => {
      const key = JSON.stringify([branchKey(), group.id, group.scope.kind === 'commit' ? group.scope.hash : null]);
      const files = listFileEntries(group.files, commentCounts());
      return { group, key, files, tree: buildFileTree(files) };
    }),
  );
  const matching = computed(() =>
    trees.value.flatMap(({ group, key, files, tree }) => {
      if (!search.value) return [{ group, key, files, tree }];
      const matches = matchFileEntries(files, search.value);
      return matches.length > 0 ? [{ group, key, files: matches, tree: filterFileTree(tree, new Set(matches)) }] : [];
    }),
  );
  const fileCount = computed(() => trees.value.reduce((sum, { files }) => sum + files.length, 0));
  const shown = computed<readonly ShownFileGroup[]>(() =>
    matching.value.map(({ group, key, files, tree }) => ({
      group,
      key,
      matchCount: files.length,
      rows: listTreeRows(layout.value === 'tree' ? tree : files, (folder) => currentFolds.value.has(folderKey(key, folder))),
    })),
  );
  const folderKeys = computed(() => matching.value.flatMap(({ key, tree }) => listFolders(tree).map((folder) => folderKey(key, folder))));
  const hasFolders = computed(() => folderKeys.value.length > 0);
  const hasExpanded = computed(() => shown.value.some(({ rows }) => rows.some(({ isExpanded }) => isExpanded)));

  function toggle(key: string, folder: FolderEntry): void {
    const id = folderKey(key, folder);
    const next = new Set(currentFolds.value);
    if (!next.delete(id)) next.add(id);
    currentFolds.value = next;
  }

  function toggleAll(): void {
    const next = new Set(currentFolds.value);
    for (const key of folderKeys.value) {
      if (hasExpanded.value) next.add(key);
      else next.delete(key);
    }
    currentFolds.value = next;
  }
  return { query, fileCount, shown, hasFolders, hasExpanded, toggle, toggleAll };
}

function folderKey(groupKey: string, { key }: FolderEntry): string {
  return `${groupKey}${key}`;
}
