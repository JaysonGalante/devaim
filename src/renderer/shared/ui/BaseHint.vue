<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../i18n/index.ts';

// A small line that adds a detail to what is above it, such as when an update check last ran. Unlike a status message,
// a screen reader does not announce it when it changes. It stays in the page, empty, while the message is null.
const { message } = defineProps<{ message: Text | string | null }>();
</script>

<template>
  <p class="field-hint"><AppText v-if="message !== null" :text="message" /></p>
</template>
