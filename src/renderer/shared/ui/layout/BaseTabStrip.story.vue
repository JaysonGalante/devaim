<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { markRaw, ref } from 'vue';
import BaseTabStrip from './BaseTabStrip.vue';

type Tab = 'open' | 'done';
const TABS = markRaw([
  { id: 'open', label: 'Open', count: 3 },
  { id: 'done', label: 'Done', count: 12 },
] as const);
const selected = ref<Tab>('open');

function show(tab: Tab): void {
  selected.value = tab;
  logEvent('show', tab);
}
</script>

<template>
  <Story title="Layout/BaseTabStrip">
    <Variant title="Playground">
      <BaseTabStrip :tabs="TABS" :selected="selected" label="Tasks" @show="show" />
    </Variant>
  </Story>
</template>
