<script setup lang="ts">
import { computed } from 'vue';
import { describeError } from '#shared/errors.ts';
import { isText } from '#shared/i18n/text.ts';
import { AppText } from '../i18n/index.ts';

// An error in the user's words: a text, such as a validation message, or a thrown error, which shows the text of a
// UserFacingError, or the unexpected-error wording with its message.
// The message hides while the error is null or undefined, and stays in the page, so a screen reader announces the next one.
const { error } = defineProps<{ error: unknown }>();

const description = computed(() => {
  if (error === null || error === undefined) return null;
  return isText(error) ? error : describeError(error);
});
</script>

<template>
  <p class="form-error" role="alert" :hidden="description === null">
    <AppText v-if="description !== null" :text="description" />
  </p>
</template>
