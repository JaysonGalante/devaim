<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// A line that tells how something goes, such as "Saved" or "Downloading 40 %". It stays in the page, empty while the
// message is null, so a screen reader announces each new message. A small one takes the size of a field hint, as under
// the forms of Settings. A strong one is the outcome a card is about, such as the result of an update check, in the
// color of the text. A visually hidden one speaks to screen readers only. An error takes the color of errors, as when a
// download fails, and stays a status: unlike BaseErrorMessage, it does not interrupt the screen reader. Each new
// announcement writes the message again, in the same element, so a screen reader says it again even in the same words,
// such as "Saved." after a second save.
const { message, announcement, isSmall, isStrong, isVisuallyHidden, isError } = defineProps<{
  message: Text | string | null;
  announcement?: number;
  isSmall?: boolean;
  isStrong?: boolean;
  isVisuallyHidden?: boolean;
  isError?: boolean;
}>();
</script>

<template>
  <p
    role="status"
    :class="[
      isVisuallyHidden ? 'visually-hidden' : isSmall ? 'field-hint' : isStrong ? 'status-strong' : 'muted',
      { 'form-error': isError },
    ]"
  >
    <AppText v-if="message !== null" :key="announcement" :text="message" />
  </p>
</template>
