<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { markRaw, ref } from 'vue';
import type { SectionPart } from './layouts.ts';
import BaseSectionedLayout from './BaseSectionedLayout.vue';
import BaseViewHeader from './BaseViewHeader.vue';

type Section = 'models' | 'accounts' | 'notifications' | 'about';
const SECTIONS = markRaw<SectionPart<Section>[]>([
  { id: 'models', label: 'Models', icon: 'cpu', description: 'Providers · Local (Ollama)' },
  { id: 'accounts', label: 'Accounts', icon: 'user', description: 'GitHub, Trello, Figma & import' },
  { id: 'notifications', label: 'Notifications', icon: 'bell', description: 'Desktop alerts' },
  { id: 'about', label: 'About', icon: 'info', isPinnedBottom: true },
]);
const section = ref<Section>('models');
</script>

<template>
  <Story title="Layout/BaseSectionedLayout">
    <div class="story-panes">
      <BaseSectionedLayout v-model="section" :sections="SECTIONS" nav-label="Settings" @show="logEvent('show', $event)">
        <template #header><BaseViewHeader title="Settings" /></template>
        <template #models><p>The models section.</p></template>
        <template #accounts><p>The accounts section.</p></template>
        <template #notifications><p>The notifications section.</p></template>
        <template #about><p>The about section.</p></template>
      </BaseSectionedLayout>
    </div>
  </Story>
</template>
