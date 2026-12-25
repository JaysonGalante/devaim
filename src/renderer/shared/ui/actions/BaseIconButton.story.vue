<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { markRaw, reactive } from 'vue';
import BaseIconButton from './BaseIconButton.vue';
import { ICONS, type IconName } from '../icons.ts';

const ICON_NAMES = markRaw(Object.keys(ICONS) as IconName[]);
const state = reactive<{ icon: IconName; label: string }>({ icon: 'plus', label: 'New project' });
</script>

<template>
  <Story title="Actions/BaseIconButton">
    <Variant title="Playground">
      <BaseIconButton :icon="state.icon" :label="state.label" @click="logEvent('click', $event)" />
      <template #controls>
        <HstSelect v-model="state.icon" title="icon" :options="ICON_NAMES" />
        <HstText v-model="state.label" title="label" />
      </template>
    </Variant>
    <Variant title="Every icon">
      <div class="story-row">
        <BaseIconButton v-for="name in ICON_NAMES" :key="name" :icon="name" :label="name" />
      </div>
    </Variant>
  </Story>
</template>
