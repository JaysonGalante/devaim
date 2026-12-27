<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseErrorMessage } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';

// What the window shows, alone, when devaim cannot read what it needs to start.
defineProps<{ error: unknown; failures: number; isStarting: boolean }>();
const emit = defineEmits<{ tryAgain: [] }>();
</script>

<template>
  <main class="welcome start-failure">
    <h1><AppText :text="text('app.start.failed')" /></h1>
    <BaseErrorMessage :error="error" :announcement="failures" />
    <p class="muted"><AppText :text="text('app.start.hint')" /></p>
    <BaseButton :label="text('common.tryAgain')" variant="primary" size="regular" :is-busy="isStarting" @click="emit('tryAgain')" />
  </main>
</template>
