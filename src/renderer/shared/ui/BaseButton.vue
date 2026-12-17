<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../i18n/index.ts';
import type { ButtonSize, ButtonVariant } from './buttons.ts';

const {
  label,
  variant = 'default',
  size = 'small',
  type = 'button',
  isBusy,
  ariaLabel,
  title,
} = defineProps<{
  label: Text | string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  type?: 'button' | 'submit';
  // While the action it started runs: the button keeps its focus and says it is unavailable, and ignores clicks.
  isBusy?: boolean;
  // A longer name, when the label alone is ambiguous in a list. It holds the label, words in the same order, so that
  // a user who speaks the label reaches the button (WCAG 2.5.3): "Edit Jira" for "Edit", not "Change Jira".
  ariaLabel?: Text | string;
  title?: Text | string;
}>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();

const render = useText();

function onClick(event: MouseEvent): void {
  if (isBusy) event.preventDefault();
  else emit('click', event);
}
</script>

<template>
  <button
    :class="['button', variant !== 'default' && `button-${variant}`, size === 'small' && 'button-small']"
    :type="type"
    :aria-disabled="isBusy || undefined"
    :aria-label="ariaLabel === undefined ? undefined : render(ariaLabel)"
    :title="title === undefined ? undefined : render(title)"
    @click="onClick"
  >
    <AppText :text="label" />
  </button>
</template>
