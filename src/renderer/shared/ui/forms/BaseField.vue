<script setup lang="ts">
import { computed, provide, useId } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';
import BaseErrorMessage from '../messages/BaseErrorMessage.vue';
import { FIELD_CONTEXT } from './field-control.ts';

// A label, the one control of the default slot, its error and its hint. The control is named by the label, described
// by the error then the hint, and marked invalid while there is an error: a validation text or a thrown error.
// The error is an alert, as in the legacy forms. For a value checked as the user types, isErrorPolite makes it wait
// for a pause, instead of interrupting the screen reader at each key. A muted label is for a small form inside something
// else, such as a comment in a diff.
const {
  label,
  hint,
  error = null,
  isErrorPolite,
  isLabelMuted,
} = defineProps<{ label: Text | string; hint?: Text | string; error?: unknown; isErrorPolite?: boolean; isLabelMuted?: boolean }>();
defineSlots<{ default(): unknown }>();

const id = useId();
const controlId = `${id}-control`;
const errorId = `${id}-error`;
const hintId = `${id}-hint`;
const isInvalid = computed(() => error !== null && error !== undefined);

provide(FIELD_CONTEXT, {
  controlId,
  describedBy: computed(() => [isInvalid.value && errorId, hint !== undefined && hintId].filter(Boolean).join(' ') || undefined),
  isInvalid,
});
</script>

<template>
  <div class="field">
    <label :class="['field-label', { 'is-muted': isLabelMuted }]" :for="controlId"><AppText :text="label" /></label>
    <slot />
    <BaseErrorMessage :id="errorId" :error="error" :is-polite="isErrorPolite" />
    <p v-if="hint !== undefined" :id="hintId" class="field-hint"><AppText :text="hint" /></p>
  </div>
</template>
