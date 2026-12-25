<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// An error that is part of what a screen shows, in the color of errors, such as why the last check of a skill failed.
// Unlike BaseErrorMessage, it is no alert: a screen reader reads it with the rest, and does not announce it.
const { message } = defineProps<{ message: Text | string }>();
</script>

<template>
  <p class="form-error"><AppText :text="message" /></p>
</template>
