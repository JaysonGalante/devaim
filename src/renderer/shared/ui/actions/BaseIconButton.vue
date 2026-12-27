<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { useText } from '../../i18n/index.ts';
import BaseIcon from '../layout/BaseIcon.vue';
import type { IconName } from '../icons.ts';
import type { ButtonHandle, ButtonSize, IconButtonVariant } from './buttons.ts';

// The label names the button for screen readers, and shows as its tooltip: the icon alone says nothing. focus()
// of its template ref gives it the focus. A small one is for a dense row, such as a line of a diff. The count shows on its
// corner, in amber, unless it is 0. It is for the eyes only: the label says it too.
const {
  icon,
  label,
  variant = 'default',
  size = 'regular',
  isBusy,
  isCurrent,
  count = 0,
} = defineProps<{
  icon: IconName;
  label: Text | string;
  variant?: IconButtonVariant;
  size?: ButtonSize;
  // While the action it started runs, as for BaseButton: it keeps its focus, says it is unavailable, and ignores clicks.
  isBusy?: boolean;
  // It opens what is on screen, such as the button of the view that the window shows.
  isCurrent?: boolean;
  // How many things wait for the user in what it opens.
  count?: number;
}>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();

const render = useText();
const button = useTemplateRef<HTMLButtonElement>('button');

function onClick(event: MouseEvent): void {
  if (!isBusy) emit('click', event);
}

defineExpose({
  focus: (options) => {
    button.value?.focus(options);
  },
} satisfies ButtonHandle);
</script>

<template>
  <button
    ref="button"
    :class="[
      'icon-button',
      variant !== 'default' && `icon-button-${variant}`,
      size === 'small' && 'icon-button-small',
      isCurrent && 'is-selected',
    ]"
    type="button"
    :aria-disabled="isBusy || undefined"
    :aria-current="isCurrent ? 'page' : undefined"
    :aria-label="render(label)"
    :title="render(label)"
    @click="onClick"
  >
    <BaseIcon :name="icon" />
    <span v-if="count > 0" class="corner-count tone-warning" aria-hidden="true">{{ count }}</span>
  </button>
</template>
