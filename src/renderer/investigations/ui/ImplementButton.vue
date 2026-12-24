<script setup lang="ts">
import { computed } from 'vue';
import { BaseButton } from '#renderer/shared/ui/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';

// Has the agent implement a fix, or sends it again once it is the chosen one. fixTitle names the fix for a screen reader,
// where several of these buttons show.
const { isChosen, fixTitle, isUnavailable } = defineProps<{ isChosen: boolean; fixTitle?: Text; isUnavailable: boolean }>();
const emit = defineEmits<{ implement: [] }>();

const label = computed(() => text(isChosen ? 'bug.fix.sendAgain' : 'bug.fix.implement'));

// The second click of a double click would send the fix twice, and so would the Enter key held down.
function implement({ detail: clicks }: MouseEvent): void {
  if (clicks <= 1) emit('implement');
}

function ignoreRepeatedKey(event: KeyboardEvent): void {
  if (event.repeat) event.preventDefault();
}
</script>

<template>
  <BaseButton
    :label="label"
    :aria-label="fixTitle && text('bug.fix.action', { action: label, title: fixTitle })"
    :variant="isChosen ? 'quiet' : 'primary'"
    size="regular"
    :is-busy="isUnavailable"
    @click="implement"
    @keydown.enter="ignoreRepeatedKey"
  />
</template>
