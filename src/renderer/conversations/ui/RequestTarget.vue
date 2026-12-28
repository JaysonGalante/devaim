<script setup lang="ts">
import { onMounted, onScopeDispose, shallowRef, useTemplateRef } from 'vue';
import { BaseHint } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { PermissionTarget } from '../domain/requests.ts';

// A part of what the agent asks to do, such as a command. A long one scrolls in its own box, so that the buttons stay near its
// start. A line then says that it goes on: some computers hide the scrollbar.
const { target } = defineProps<{ target: PermissionTarget }>();

const box = useTemplateRef<HTMLElement>('box');
const goesOn = shallowRef(false);

const resizes = new ResizeObserver(measure);
onMounted(() => {
  measure();
  if (box.value) resizes.observe(box.value);
});
onScopeDispose(() => {
  resizes.disconnect();
});

function measure(): void {
  if (box.value) goesOn.value = box.value.scrollHeight > box.value.clientHeight + 1;
}
</script>

<template>
  <p v-if="target.name !== null" class="target-name muted mono">{{ target.name }}</p>
  <pre ref="box" class="target-text mono">{{ target.text }}</pre>
  <BaseHint v-if="goesOn" :message="text('conversations.permission.long')" />
</template>

<style scoped lang="scss">
.target-name {
  margin: 0 0 var(--space-1);
}

.target-text {
  max-height: max(40cqh, 6rem);
  margin: 0 0 var(--space-2);
  padding: var(--space-2) var(--space-2-5);
  overflow: auto;
  border-radius: var(--radius-md);
  background: var(--bg-code);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
