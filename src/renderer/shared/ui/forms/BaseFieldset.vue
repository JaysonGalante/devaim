<script setup lang="ts">
import { useId } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// A group of controls under its legend, described by its hint. isSpaced leaves under the legend the gap that a field
// leaves under its label, for controls that are no row of options, such as the model of a scheduled task.
const { legend, hint, isSpaced } = defineProps<{ legend: Text | string; hint?: Text | string; isSpaced?: boolean }>();
defineSlots<{ default(): unknown }>();

const hintId = `${useId()}-hint`;
</script>

<template>
  <fieldset class="field" :aria-describedby="hint === undefined ? undefined : hintId">
    <legend :class="['field-label', { 'is-spaced': isSpaced }]"><AppText :text="legend" /></legend>
    <slot />
    <p v-if="hint !== undefined" :id="hintId" class="field-hint"><AppText :text="hint" /></p>
  </fieldset>
</template>
