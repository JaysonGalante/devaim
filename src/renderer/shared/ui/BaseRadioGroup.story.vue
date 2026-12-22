<script setup lang="ts">
import { markRaw, ref } from 'vue';
import type { SelectOption } from './fields.ts';
import BaseRadioGroup from './BaseRadioGroup.vue';

type Theme = 'system' | 'dark' | 'light';
const OPTIONS = markRaw<SelectOption<Theme>[]>([
  { value: 'system', label: 'Same as the system' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
]);
const theme = ref<Theme>('system');
</script>

<template>
  <Story title="Forms/BaseRadioGroup">
    <Variant title="A choice under a legend">
      <BaseRadioGroup v-model="theme" legend="Theme" hint="The window follows it at once." :options="OPTIONS" />
    </Variant>
  </Story>
</template>
