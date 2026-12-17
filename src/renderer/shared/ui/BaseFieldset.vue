<script setup lang="ts">
import { useId } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../i18n/index.ts';

// A group of radios or checkboxes under its legend, described by its hint.
const { legend, hint } = defineProps<{ legend: Text | string; hint?: Text | string }>();
defineSlots<{ default(): unknown }>();

const hintId = `${useId()}-hint`;
</script>

<template>
  <fieldset class="field" :aria-describedby="hint === undefined ? undefined : hintId">
    <legend class="field-label"><AppText :text="legend" /></legend>
    <slot />
    <p v-if="hint !== undefined" :id="hintId" class="field-hint"><AppText :text="hint" /></p>
  </fieldset>
</template>
