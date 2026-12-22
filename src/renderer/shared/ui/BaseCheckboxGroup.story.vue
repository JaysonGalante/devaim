<script setup lang="ts">
import { markRaw, reactive } from 'vue';
import type { SelectOption } from './fields.ts';
import BaseCheckboxGroup from './BaseCheckboxGroup.vue';

const DAYS = markRaw<SelectOption<number>[]>([
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
]);
const state = reactive<{ checked: readonly number[] }>({ checked: [1] });
</script>

<template>
  <Story title="Forms/BaseCheckboxGroup">
    <Variant title="The days of a week">
      <BaseCheckboxGroup v-model="state.checked" label="Days" :options="DAYS" />
    </Variant>
  </Story>
</template>
