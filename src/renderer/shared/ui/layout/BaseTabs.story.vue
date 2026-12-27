<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { markRaw, ref } from 'vue';
import type { ViewPart } from './layouts.ts';
import BaseTabs from './BaseTabs.vue';

type Tab = 'terminal' | 'diff' | 'review';
const TABS = markRaw<ViewPart<Tab>[]>([
  { id: 'terminal', label: 'Terminal' },
  { id: 'diff', label: 'Diff' },
  { id: 'review', label: 'Review' },
]);
const tab = ref<Tab>('terminal');
</script>

<template>
  <Story title="Layout/BaseTabs">
    <Variant title="Playground">
      <BaseTabs v-model="tab" label="Panels of the project" :tabs="TABS" @show="(...args) => logEvent('show', args)">
        <template #terminal><p>The terminal panel.</p></template>
        <template #diff><p>The diff panel.</p></template>
        <template #review><p>The review panel.</p></template>
      </BaseTabs>
    </Variant>
    <Variant title="Eager">
      <BaseTabs v-model="tab" label="Panels of the project" :tabs="TABS" is-eager @show="(...args) => logEvent('show', args)">
        <template #terminal><p>The terminal panel.</p></template>
        <template #diff><p>The diff panel, in the page from the start.</p></template>
        <template #review><p>The review panel, in the page from the start.</p></template>
      </BaseTabs>
    </Variant>
  </Story>
</template>
