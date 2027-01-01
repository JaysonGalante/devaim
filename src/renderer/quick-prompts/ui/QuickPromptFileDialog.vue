<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue';
import { BaseButton, BaseDialog } from '#renderer/shared/ui/index.ts';
import type { QuickPromptFile } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

const { file, line } = defineProps<{ file: QuickPromptFile; line: number }>();
const emit = defineEmits<{ close: [] }>();
const open = shallowRef(true);
const selected = useTemplateRef<HTMLElement[]>('selected');
const lines = computed(() => file.content.split('\n'));

function showLine(): void {
  selected.value?.[0]?.scrollIntoView({ block: 'center' });
}
</script>

<template>
  <BaseDialog
    v-model:open="open"
    :title="text('quickPrompts.fileLine', { path: file.path, line })"
    @shown="showLine"
    @closed="emit('close')"
  >
    <p class="muted file-source">{{ file.source }}</p>
    <pre class="source" tabindex="0"><code><span
      v-for="(value, index) in lines"
      :key="index"
      :ref="index + 1 === line ? 'selected' : undefined"
      :class="{ 'is-cited': index + 1 === line }"
    ><span class="line-number" aria-hidden="true">{{ index + 1 }}</span>{{ value }}{{ '\n' }}</span></code></pre>
    <template #footer><BaseButton :label="text('common.close')" @click="open = false" /></template>
  </BaseDialog>
</template>

<style scoped lang="scss">
.file-source {
  padding-inline: var(--space-4);
  overflow-wrap: anywhere;
}
.source {
  margin: 0 var(--space-4);
  padding: var(--space-2);
  max-height: 55vh;
  overflow: auto;
  background: var(--bg-elevated);
}
.line-number {
  display: inline-block;
  min-width: 6ch;
  padding-right: var(--space-2);
  text-align: right;
  color: var(--text-muted);
  user-select: none;
}
.is-cited {
  background: var(--accent-soft);
}
</style>
