<script setup lang="ts">
import { computed, useId, useTemplateRef } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseSubsectionHeader } from '#renderer/shared/ui/index.ts';
import type { ChangedFile } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { describeFileStatus, listFileRows } from '../domain/changes.ts';
import type { FileChoice, FileGroup } from '../domain/changes-views.ts';
import CommentCount from './CommentCount.vue';
import FilePath from './FilePath.vue';
import LineCounts from './LineCounts.vue';
import { useKeptFocus } from './use-kept-focus.ts';

// The files that changed, in groups, each with the letter of git for what changed, its lines added and removed, and the
// count of its comments.
const { groups, commentCounts, chosen } = defineProps<{
  groups: readonly FileGroup[];
  commentCounts: ReadonlyMap<ChangedFile, number>;
  chosen: FileChoice | undefined;
}>();
const emit = defineEmits<{ choose: [file: FileChoice] }>();

const render = useText();
const id = useId();
const list = useTemplateRef<HTMLElement>('list');
const shownGroups = computed(() =>
  groups.map((group) => ({
    ...group,
    titleId: `${id}-${group.id}`,
    rows: listFileRows(group.files).map((row) => ({ ...row, status: render(describeFileStatus(row.file)) })),
  })),
);

useKeptFocus(list);

function isChosen(file: ChangedFile, { scope }: FileGroup): boolean {
  return file === chosen?.file && scope === chosen.scope;
}
</script>

<template>
  <div ref="list" class="file-groups" role="group" tabindex="-1" :aria-label="render(text('projects.changes.filesLabel'))">
    <section v-for="group in shownGroups" :key="group.titleId">
      <BaseSubsectionHeader
        class="group-header"
        :title="group.title"
        :title-id="group.titleId"
        :title-level="2"
        :count="group.files.length"
      />
      <ul class="file-list" :aria-labelledby="group.titleId">
        <li v-for="{ key, file, status } in group.rows" :key="key">
          <button
            type="button"
            :class="['file-item', { 'is-selected': isChosen(file, group) }]"
            :title="file.path"
            :data-item="file.path"
            :aria-current="isChosen(file, group) || undefined"
            @click="emit('choose', { file, scope: group.scope })"
          >
            <span v-if="file.status" :class="['file-status', `status-${file.status}`]" role="img" :aria-label="status" :title="status">{{
              file.status
            }}</span>
            <FilePath class="path" :path="file.path" />
            <CommentCount v-if="commentCounts.has(file)" :count="commentCounts.get(file) ?? 0" />
            <LineCounts v-if="file.lines" :lines="file.lines" />
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped lang="scss">
@use './list-item' as *;

.file-groups {
  overflow-y: auto;
}

.file-groups:focus-visible {
  outline-offset: var(--focus-ring-offset-inset);
}

.group-header {
  padding: var(--space-2-5) var(--space-3) var(--space-1);
}

.file-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.file-item {
  @include list-item;

  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-size-min);
  padding: var(--space-1) var(--space-3);
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
}

.path {
  flex: 1;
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
