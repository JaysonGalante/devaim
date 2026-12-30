<script setup lang="ts">
import { computed, shallowRef, useId, useTemplateRef } from 'vue';
import { BaseSubsectionHeader } from '#renderer/shared/ui/index.ts';
import type { FileLayout, FolderEntry, TreeRow } from '../domain/changed-file-tree.ts';
import { type FileChoice, matchesFileChoice } from '../domain/changes-views.ts';
import ChangedFileRow from './ChangedFileRow.vue';
import type { ShownFileGroup } from './use-file-pane.ts';

const { shown, layout, chosen } = defineProps<{
  shown: ShownFileGroup;
  layout: FileLayout;
  chosen: FileChoice | undefined;
}>();
const emit = defineEmits<{ choose: [file: FileChoice]; toggle: [folder: FolderEntry] }>();

const titleId = useId();
const list = useTemplateRef<HTMLUListElement>('list');
const focused = shallowRef<string>();
const isTree = computed(() => layout === 'tree');
const tabStop = computed(() => shown.rows.find(({ entry }) => entry.key === focused.value) ?? shown.rows.find(isChosen) ?? shown.rows[0]);

function isChosen({ entry }: TreeRow): boolean {
  return entry.kind === 'file' && matchesFileChoice(chosen, entry.file, shown.group.scope);
}

function activate({ entry }: TreeRow): void {
  if (entry.kind === 'folder') emit('toggle', entry);
  else emit('choose', { file: entry.file, scope: shown.group.scope });
}

function move(event: KeyboardEvent): void {
  if (!isTree.value || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const buttons = [...(list.value?.querySelectorAll<HTMLButtonElement>('button[data-item]') ?? [])];
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  const row = shown.rows[index];
  if (!row) return;
  const { entry, parent, isExpanded } = row;
  let next: number | undefined;
  switch (event.key) {
    case 'ArrowDown':
      next = index + 1;
      break;
    case 'ArrowUp':
      next = index - 1;
      break;
    case 'Home':
      next = 0;
      break;
    case 'End':
      next = buttons.length - 1;
      break;
    case 'ArrowLeft':
      if (entry.kind === 'folder' && isExpanded) emit('toggle', entry);
      else if (parent) next = shown.rows.findIndex(({ entry }) => entry === parent);
      break;
    case 'ArrowRight':
      if (entry.kind === 'folder' && !isExpanded) emit('toggle', entry);
      else if (isExpanded) next = index + 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  if (next !== undefined) buttons[next]?.focus();
}
</script>

<template>
  <section>
    <BaseSubsectionHeader class="group-header" :title="shown.group.title" :title-id="titleId" :title-level="2" :count="shown.matchCount" />
    <ul v-if="isTree" ref="list" class="file-list" role="tree" :aria-labelledby="titleId" @keydown="move">
      <li v-for="row in shown.rows" :key="row.entry.key" role="none">
        <ChangedFileRow
          role="treeitem"
          :row="row"
          :group-id="shown.group.id"
          :is-chosen="isChosen(row)"
          :is-viewed="shown.viewed.has(row.entry.key)"
          is-tree
          :aria-expanded="row.isExpanded"
          :aria-level="row.level"
          :aria-posinset="row.position"
          :aria-setsize="row.size"
          :tabindex="row === tabStop ? 0 : -1"
          @focus="focused = row.entry.key"
          @click="activate(row)"
        />
      </li>
    </ul>
    <ul v-else class="file-list" role="list" :aria-labelledby="titleId">
      <li v-for="row in shown.rows" :key="row.entry.key">
        <ChangedFileRow
          :row="row"
          :group-id="shown.group.id"
          :is-chosen="isChosen(row)"
          :is-viewed="shown.viewed.has(row.entry.key)"
          @click="activate(row)"
        />
      </li>
    </ul>
  </section>
</template>

<style scoped lang="scss">
.group-header {
  padding: var(--space-2-5) var(--space-3) var(--space-1);
}

.file-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
