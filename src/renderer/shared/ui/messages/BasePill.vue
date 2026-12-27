<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';
import type { Tone } from './tones.ts';

// A short state or kind, such as "Running" or "MCP". Without a tone, it stays grey. The before slot draws a mark before the label,
// such as the dot of a language.
const { label, tone } = defineProps<{ label: Text | string; tone?: Tone }>();
defineSlots<{ before?(): unknown }>();
</script>

<template>
  <span :class="['pill', tone && `tone-${tone}`]">
    <slot name="before" />
    <AppText :text="label" />
  </span>
</template>
