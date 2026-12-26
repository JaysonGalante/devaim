<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import { useRelativeTime } from '../../i18n/index.ts';
import BaseIcon from '../layout/BaseIcon.vue';
import BaseButton from './BaseButton.vue';
import type { ButtonHandle } from './buttons.ts';
import { useWholeTurn } from './use-whole-turn.ts';

// The button that reads again what a screen shows: an arrow with the time of the last read, or with words where "Refresh"
// does not say enough, such as "Sync now". A time alone does not say what the button does: its name and its tooltip do. The
// tooltip would also describe the button to a screen reader, which would then say "Refresh" twice: the empty description
// prevents it.
const { label, readAt, isReading, isUnavailable } = defineProps<
  {
    // While it reads: the arrow turns, and the button keeps its focus, says it is unavailable, and ignores clicks.
    isReading: boolean;
    // While another action would clash with the read, such as a push to Confluence: the same, but the arrow does not turn.
    isUnavailable?: boolean;
  } & (
    | { label: Text; readAt?: never }
    // When what the screen shows was last read, in milliseconds, and 0 before the first read.
    | { label?: never; readAt: number }
  )
>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();

const button = useTemplateRef<ButtonHandle>('button');
const isTurning = useWholeTurn(() => isReading);
const age = useRelativeTime(() => (readAt ? new Date(readAt).toISOString() : null), 'short');
// What the button shows in place of "Refresh". Null before the first read, and with words.
const state = computed(() => {
  if (label) return null;
  return isTurning.value ? text('shared.refresh.reading') : age.value;
});

defineExpose({
  focus: (options) => {
    button.value?.focus(options);
  },
} satisfies ButtonHandle);
</script>

<template>
  <BaseButton
    ref="button"
    :class="['refresh-button', isTurning && 'is-turning']"
    :label="label ?? state ?? text('common.refresh')"
    :variant="label ? 'default' : 'quiet'"
    :is-busy="isReading || isUnavailable"
    :aria-label="state ? joinTexts([text('common.refresh'), state], ', ') : undefined"
    :title="state ? text('common.refresh') : undefined"
    :aria-description="state ? '' : undefined"
    @click="emit('click', $event)"
  >
    <template #before>
      <BaseIcon class="refresh-arrow" name="refresh" />
      <BaseIcon class="refresh-dots" name="more" />
    </template>
  </BaseButton>
</template>
