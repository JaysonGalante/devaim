<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// A warning that is part of what a screen shows, in the warning box, such as the variable that has Claude Code bill
// an API key instead of the Claude plan. Unlike BaseBanner, it is no status: a screen reader reads it with the rest,
// and does not announce it.
const { message } = defineProps<{ message: Text | string }>();
</script>

<template>
  <p class="banner banner-inline"><AppText :text="message" /></p>
</template>
