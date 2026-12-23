<script setup lang="ts">
import { computed, onBeforeUpdate, onUpdated, useTemplateRef } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import type { ChangedFile } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { describeFileStatus, listFileRows } from '../domain/changes.ts';

// The files changed in a worktree, each with the letter of git for what changed. A path too long shows its end, as its box
// is written from right to left. The bdi keeps the order of the path itself: else, a dot that starts it would end it.
const { files, chosenFile } = defineProps<{ files: readonly ChangedFile[]; chosenFile: ChangedFile | undefined }>();
const emit = defineEmits<{ choose: [file: ChangedFile] }>();

const render = useText();
const list = useTemplateRef<HTMLElement>('list');
const rows = computed(() => listFileRows(files).map((row) => ({ ...row, status: render(describeFileStatus(row.file)) })));

// The file with the focus can leave the list, such as once the agent commits it. The keyboard then goes on from the next
// file still listed, from the last one, or from the list once it is empty. The paths are those from the focus on.
let pathsFromFocus: string[] | null = null;

function listButtons(): HTMLElement[] {
  return [...(list.value?.querySelectorAll<HTMLElement>('button') ?? [])];
}

onBeforeUpdate(() => {
  const buttons = listButtons();
  const index = buttons.findIndex((button) => button === document.activeElement);
  pathsFromFocus = index === -1 ? null : buttons.slice(index).map((button) => button.title);
});
onUpdated(() => {
  if (!pathsFromFocus || document.activeElement !== document.body) return;
  const buttons = listButtons();
  const buttonsByPath = new Map(buttons.map((button) => [button.title, button]));
  const nextPath = pathsFromFocus.find((path) => buttonsByPath.has(path)) ?? '';
  (buttonsByPath.get(nextPath) ?? buttons.at(-1) ?? list.value)?.focus({ preventScroll: true });
});
</script>

<template>
  <ul ref="list" class="file-list" tabindex="-1" :aria-label="render(text('projects.changes.filesLabel'))">
    <li v-for="{ key, file, status } in rows" :key="key">
      <button
        type="button"
        :class="['file-item', { 'is-selected': file === chosenFile }]"
        :title="file.path"
        :aria-current="file === chosenFile || undefined"
        @click="emit('choose', file)"
      >
        <span :class="['file-status', `status-${file.status}`]" role="img" :aria-label="status" :title="status">{{ file.status }}</span>
        <span class="file-path"
          ><bdi dir="ltr">{{ file.path }}</bdi></span
        >
      </button>
    </li>
  </ul>
</template>
