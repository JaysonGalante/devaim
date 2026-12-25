<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';
import type { Tone } from './tones.ts';

// A short state or kind, such as "Running" or "MCP". Without a tone, it stays grey.
const { label, tone } = defineProps<{ label: Text | string; tone?: Tone }>();
</script>

<template>
  <span :class="['pill', tone && `tone-${tone}`]">
    <AppText :text="label" />
  </span>
</template>
