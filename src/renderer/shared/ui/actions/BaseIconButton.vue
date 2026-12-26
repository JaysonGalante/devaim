<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { useText } from '../../i18n/index.ts';
import BaseIcon from '../layout/BaseIcon.vue';
import type { IconName } from '../icons.ts';
import type { ButtonHandle } from './buttons.ts';

// The label names the button for screen readers, and shows as its tooltip: the icon alone says nothing. focus()
// of its template ref gives it the focus.
const { icon, label } = defineProps<{ icon: IconName; label: Text | string }>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();

const render = useText();
const button = useTemplateRef<HTMLButtonElement>('button');

defineExpose({
  focus: (options) => {
    button.value?.focus(options);
  },
} satisfies ButtonHandle);
</script>

<template>
  <button ref="button" class="icon-button" type="button" :aria-label="render(label)" :title="render(label)" @click="emit('click', $event)">
    <BaseIcon :name="icon" />
  </button>
</template>
