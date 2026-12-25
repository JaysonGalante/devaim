<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// What a list or a panel shows when it has nothing yet, and a hint of how to fill it.
const { message, hint } = defineProps<{ message: Text | string; hint?: Text | string }>();
</script>

<template>
  <div class="empty-state">
    <p><AppText :text="message" /></p>
    <p v-if="hint !== undefined" class="muted"><AppText :text="hint" /></p>
  </div>
</template>
