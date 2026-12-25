<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// A small line that adds a detail to what is above it, such as when an update check last ran. Unlike a status message,
// a screen reader does not announce it when it changes. It stays in the page, empty, while the message is null. The
// default slot ends the line, after a space, such as with the link button that opens another section.
const { message } = defineProps<{ message: Text | string | null }>();
const slots = defineSlots<{ default?(): unknown }>();
</script>

<template>
  <p class="field-hint">
    <AppText v-if="message !== null" :text="message" /><template v-if="slots.default">{{ ' ' }}<slot /></template>
  </p>
</template>
