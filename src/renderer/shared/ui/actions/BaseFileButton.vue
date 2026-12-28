<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { useText } from '../../i18n/index.ts';
import BaseIcon from '../layout/BaseIcon.vue';
import type { IconName } from '../icons.ts';
import BaseButton from './BaseButton.vue';
import type { ButtonVariant } from './buttons.ts';

// A button that lets the user pick files of their computer, in the window of the system, then reports them with pick. The same files
// can be picked again.
const { label, icon, variant } = defineProps<{ label: Text | string; icon: IconName; variant?: ButtonVariant }>();
const emit = defineEmits<{ pick: [files: File[]] }>();

const render = useText();
const input = useTemplateRef<HTMLInputElement>('input');

function report(): void {
  if (!input.value) return;
  const files = [...(input.value.files ?? [])];
  input.value.value = '';
  if (files.length > 0) emit('pick', files);
}
</script>

<template>
  <BaseButton :label="label" :variant="variant" @click="input?.click()">
    <template #before><BaseIcon :name="icon" /></template>
  </BaseButton>
  <input ref="input" type="file" multiple hidden :aria-label="render(label)" @change="report" />
</template>
