<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseIcon, BaseIconButton, type ButtonHandle } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';

// The files that go with a message, by their names. The user can remove them until the message goes.
// Removing one gives the keyboard to the next one, and emptied tells that there is none left.
const { files, canRemove } = defineProps<{
  files: ReadonlyArray<{ readonly id: string; readonly name: string; readonly isImage: boolean; readonly isReading?: boolean }>;
  canRemove?: boolean;
}>();
const emit = defineEmits<{ remove: [id: string]; emptied: [] }>();

const render = useText();
const buttons = useTemplateRef<ButtonHandle[]>('buttons');

async function remove(id: string, index: number): Promise<void> {
  emit('remove', id);
  await nextTick();
  if (files.length === 0) emit('emptied');
  else buttons.value?.[Math.min(index, files.length - 1)]?.focus();
}

// The next button has the focus at once, and a key held down would press it too.
function ignoreRepeat(event: KeyboardEvent): void {
  if (event.repeat) event.preventDefault();
}
</script>

<template>
  <ul
    v-if="files.length > 0"
    class="attachments"
    :class="{ 'is-short': canRemove }"
    :aria-label="render(text('conversations.message.attachments'))"
  >
    <li v-for="(file, index) in files" :key="file.id" class="attachment" :aria-busy="file.isReading || undefined">
      <BaseIcon :name="file.isImage ? 'image' : 'file'" />
      <span class="attachment-name" :title="file.name">{{ file.name }}</span>
      <BaseIconButton
        v-if="canRemove"
        ref="buttons"
        icon="close"
        size="small"
        :label="text('conversations.message.detach', { file: file.name })"
        @click="remove(file.id, index)"
        @keydown="ignoreRepeat"
      />
    </li>
  </ul>
</template>

<style scoped lang="scss">
.attachments {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1-5);
  margin: 0;
  padding: 0;
  list-style: none;
}

// The message and its buttons stay in sight under it.
.attachments.is-short {
  max-height: 72px;
  overflow-y: auto;
}

.attachment {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
  max-width: 100%;
  padding: var(--space-1) var(--space-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  font-size: var(--font-size-xs);
}

.attachment[aria-busy] {
  color: var(--text-muted);
}

.attachment-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
