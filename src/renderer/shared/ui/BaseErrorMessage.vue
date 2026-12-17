<script setup lang="ts">
import { computed } from 'vue';
import { describeError } from '#shared/errors.ts';
import { isText } from '#shared/i18n/text.ts';
import { AppText } from '../i18n/index.ts';

// An error in the user's words: a text, such as a validation message, or a thrown error, which shows the text of a
// UserFacingError, or the unexpected-error wording with its message.
// It is an alert: it interrupts the screen reader. It hides while the error is null or undefined, and stays in the
// page, so the next one is announced. A polite error, for a value checked as the user types, waits for a pause
// instead: it stays in the page, empty and out of the flow, so each change of its text is announced.
const { error, isPolite } = defineProps<{ error: unknown; isPolite?: boolean }>();

const description = computed(() => {
  if (error === null || error === undefined) return null;
  return isText(error) ? error : describeError(error);
});
</script>

<template>
  <p v-if="isPolite" class="form-error live-region" aria-live="polite">
    <AppText v-if="description !== null" :text="description" />
  </p>
  <p v-else class="form-error" role="alert" :hidden="description === null">
    <AppText v-if="description !== null" :text="description" />
  </p>
</template>
