<script setup lang="ts">
import { computed } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseIcon } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { TreeRow } from '../domain/changed-file-tree.ts';
import { describeFileStatus } from '../domain/changes.ts';
import CommentCount from './CommentCount.vue';
import FilePath from './FilePath.vue';
import LineCounts from './LineCounts.vue';

const { row, groupId, isChosen, isTree, isViewed } = defineProps<{
  row: TreeRow;
  groupId: string;
  isChosen: boolean;
  isTree?: boolean;
  isViewed: boolean;
}>();
const render = useText();
const spokenPath = computed(() =>
  isTree && row.entry.kind === 'file' && row.entry.file.path !== row.entry.name ? row.entry.file.path : undefined,
);
</script>

<template>
  <button
    type="button"
    :class="['file-item', { 'is-selected': isChosen, 'folder-item': row.entry.kind === 'folder', 'is-viewed': isViewed }]"
    :style="{ '--depth': row.level - 1 }"
    :title="row.entry.kind === 'folder' ? row.entry.path : row.entry.file.path"
    :data-item="`${groupId}\0${row.entry.key}`"
    :data-row="row.entry.kind === 'file' ? row.entry.file.path : undefined"
    :aria-current="isChosen || undefined"
  >
    <template v-if="row.entry.kind === 'folder'">
      <BaseIcon :name="row.isExpanded ? 'chevron-down' : 'chevron'" />
      <BaseIcon name="folder" />
      <FilePath class="path" :path="row.entry.name" />
      <span
        class="folder-count"
        role="img"
        :aria-label="
          render(
            text(row.entry.fileCount === 1 ? 'projects.changes.folderOneFile' : 'projects.changes.folderFiles', {
              count: row.entry.fileCount,
            }),
          )
        "
        >{{ row.entry.fileCount }}</span
      >
      <CommentCount v-if="!row.isExpanded && row.entry.commentCount > 0" :count="row.entry.commentCount" />
    </template>
    <template v-else>
      <span
        v-if="row.entry.file.status"
        :class="['file-status', `status-${row.entry.file.status}`]"
        role="img"
        :aria-label="render(describeFileStatus(row.entry.file))"
        :title="render(describeFileStatus(row.entry.file))"
        >{{ row.entry.file.status }}</span
      >
      <FilePath class="path" :path="isTree ? row.entry.name : row.entry.file.path" :aria-hidden="spokenPath !== undefined || undefined" />
      <span v-if="spokenPath !== undefined" class="visually-hidden">{{ spokenPath }}</span>
      <CommentCount v-if="row.entry.commentCount > 0" :count="row.entry.commentCount" />
      <LineCounts v-if="row.entry.file.lines" :lines="row.entry.file.lines" />
    </template>
    <span
      v-if="isViewed"
      class="viewed-mark"
      role="img"
      :aria-label="render(text(row.entry.kind === 'folder' ? 'projects.changes.folderViewed' : 'projects.changes.viewed'))"
      ><BaseIcon name="check"
    /></span>
  </button>
</template>

<style scoped lang="scss">
@use './list-item' as *;

.file-item {
  @include list-item;

  --file-indent: var(--space-3);

  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-size-min);
  padding: var(--space-1) var(--space-3);
  padding-inline-start: calc(var(--space-3) + min(var(--depth), 7) * var(--file-indent));
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
}

.path {
  flex: 1 1 9ch;
  min-width: min(100%, 8ch);
}

@container (max-width: 260px) {
  .file-item {
    --file-indent: var(--space-1);
  }
}

.folder-item {
  color: var(--text-muted);
}

.folder-count {
  flex: none;
  font-size: var(--font-size-xs);
}

.is-viewed .path {
  color: var(--text-muted);
}

.viewed-mark {
  display: inline-flex;
  flex: none;
  color: var(--success);
}

.file-status {
  flex: none;
  width: 2ch;
  font-weight: var(--font-weight-bold);
}

.status-M {
  color: var(--warning);
}

.status-A,
.status-U {
  color: var(--success);
}

.status-D {
  color: var(--danger);
}
</style>
