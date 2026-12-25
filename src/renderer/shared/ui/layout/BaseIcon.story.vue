<script setup lang="ts">
import { markRaw } from 'vue';
import BaseIcon from './BaseIcon.vue';
import { ICONS, type IconName } from '../icons.ts';

const ICON_NAMES = markRaw(Object.keys(ICONS) as IconName[]);
</script>

<template>
  <Story title="Layout/BaseIcon">
    <div class="story-row">
      <span v-for="name in ICON_NAMES" :key="name" class="story-row">
        <BaseIcon :name="name" />
        <code>{{ name }}</code>
      </span>
    </div>
  </Story>
</template>
