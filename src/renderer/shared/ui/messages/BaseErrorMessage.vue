<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue';
import { describeError } from '#shared/errors.ts';
import { isText } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// An error in the user's words: a text, such as a validation message, or a thrown error, which shows the text of a
// UserFacingError, or the unexpected-error wording with its message.
// It is an alert: it interrupts the screen reader. It hides while the error is null or undefined, and stays in the
// page, so the next one is announced. A polite error, for a value checked as the user types, waits for a pause
// instead: it stays in the page, empty and out of the flow, so each change of its text is announced. isScrolledTo brings
// each new error into view. It is for an action of the user, which can be far from it, and never for a read of devaim.
const { error, isPolite, isScrolledTo } = defineProps<{ error: unknown; isPolite?: boolean; isScrolledTo?: boolean }>();

const description = computed(() => {
  if (error === null || error === undefined) return null;
  return isText(error) ? error : describeError(error);
});
const alert = useTemplateRef<HTMLElement>('alert');

function scrollToError(): void {
  if (isScrolledTo && description.value !== null) alert.value?.scrollIntoView({ block: 'nearest' });
}

watch(() => error, scrollToError, { flush: 'post' });
</script>

<template>
  <p v-if="isPolite" class="form-error live-region" aria-live="polite">
    <AppText v-if="description !== null" :text="description" />
  </p>
  <p v-else ref="alert" class="form-error" role="alert" :hidden="description === null">
    <AppText v-if="description !== null" :text="description" />
  </p>
</template>
