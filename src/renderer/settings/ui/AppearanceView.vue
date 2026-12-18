<script setup lang="ts">
import { useTheme } from '../application/use-theme.ts';
import AppearanceSection from './AppearanceSection.vue';

// Settings → Appearance, on the theme the settings hold. The settings are seeded when the window starts.
const { theme, error, choose } = useTheme();
</script>

<template>
  <AppearanceSection v-if="theme !== undefined" :model-value="theme" :error="error" @update:model-value="choose" />
</template>
