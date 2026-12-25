<script setup lang="ts">
import { computed, provide, useId } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';
import { FIELD_CONTEXT } from './field-control.ts';

// A muted label and its control on one line, such as "Model" and its select in a toolbar.
const { label } = defineProps<{ label: Text | string }>();
defineSlots<{ default(): unknown }>();

const controlId = `${useId()}-control`;

provide(FIELD_CONTEXT, { controlId, describedBy: computed(() => undefined), isInvalid: computed(() => false) });
</script>

<template>
  <label class="field-inline" :for="controlId">
    <span class="field-inline-label"><AppText :text="label" /></span>
    <slot />
  </label>
</template>
