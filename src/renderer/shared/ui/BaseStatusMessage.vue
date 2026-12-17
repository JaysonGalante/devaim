<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../i18n/index.ts';

// A line that tells how something goes, such as "Saved" or "Downloading 40 %". It stays in the page, empty while the
// message is null, so a screen reader announces each new message. A visually hidden one speaks to screen readers only.
const { message, isVisuallyHidden } = defineProps<{ message: Text | string | null; isVisuallyHidden?: boolean }>();
</script>

<template>
  <p role="status" :class="isVisuallyHidden ? 'visually-hidden' : 'muted'">
    <AppText v-if="message !== null" :text="message" />
  </p>
</template>
