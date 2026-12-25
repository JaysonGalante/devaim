<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { markRaw, ref } from 'vue';
import type { ViewPart } from './layouts.ts';
import BaseSectionedLayout from './BaseSectionedLayout.vue';
import BaseViewHeader from './BaseViewHeader.vue';

type Section = 'general' | 'accounts' | 'notifications';
const SECTIONS = markRaw<ViewPart<Section>[]>([
  { id: 'general', label: 'General' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'notifications', label: 'Notifications' },
]);
const section = ref<Section>('general');
</script>

<template>
  <Story title="Layout/BaseSectionedLayout">
    <div class="story-panes">
      <BaseSectionedLayout v-model="section" :sections="SECTIONS" nav-label="Settings" @show="logEvent('show', $event)">
        <template #header><BaseViewHeader title="Settings" /></template>
        <template #general><p>The general section.</p></template>
        <template #accounts><p>The accounts section.</p></template>
        <template #notifications><p>The notifications section.</p></template>
      </BaseSectionedLayout>
    </div>
  </Story>
</template>
