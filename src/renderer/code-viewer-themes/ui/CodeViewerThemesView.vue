<script setup lang="ts">
import { useChosenTheme } from '../application/use-chosen-theme.ts';
import { useSampleChoice } from '../application/use-sample-choice.ts';
import CodeViewerThemesSection from './CodeViewerThemesSection.vue';

// The themes of the code, in Settings → Appearance, on the one that the settings hold.
const { theme, error, choose } = useChosenTheme();
const { sample, choose: chooseSample } = useSampleChoice();
</script>

<template>
  <CodeViewerThemesSection :theme="theme" :sample="sample" :error="error" @choose="choose" @choose-sample="chooseSample" />
</template>
