<script setup lang="ts">
import { useSetting } from '../application/use-setting.ts';
import AppearanceSection from './AppearanceSection.vue';

// Settings → Appearance, on the theme the settings hold. The settings are seeded when the window starts.
const { value: theme, error, change } = useSetting('theme');
</script>

<template>
  <AppearanceSection v-if="theme !== undefined" :model-value="theme" :error="error" @update:model-value="change" />
</template>
