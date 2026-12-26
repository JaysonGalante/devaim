<script setup lang="ts">
import { markRaw, ref } from 'vue';
import type { SelectOption } from './fields.ts';
import BaseSegmentedControl from './BaseSegmentedControl.vue';

type View = 'uncommitted' | 'branch' | 'commits';
const OPTIONS = markRaw<SelectOption<View>[]>([
  { value: 'uncommitted', label: 'Uncommitted' },
  { value: 'branch', label: 'Whole branch' },
  { value: 'commits', label: 'By commit' },
]);
const view = ref<View | null>('branch');
const noView = ref<View | null>(null);
</script>

<template>
  <Story title="Forms/BaseSegmentedControl">
    <Variant title="The views of a panel">
      <BaseSegmentedControl v-model="view" label="Changes to show" :options="OPTIONS" />
    </Variant>
    <Variant title="Nothing chosen yet">
      <BaseSegmentedControl v-model="noView" label="Changes to show" :options="OPTIONS" />
    </Variant>
  </Story>
</template>
