<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseDialog } from '#renderer/shared/ui/index.ts';
import type { ReviewSummary } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

// Asks the user before devaim stops the session of a review that runs, to run the review again.
const { review } = defineProps<{ review: ReviewSummary }>();
const emit = defineEmits<{ confirm: []; close: [] }>();
</script>

<template>
  <BaseDialog :open="true" :title="text('review.runAgain.title', { review: review.label })" size="narrow" @update:open="emit('close')">
    <p><AppText :text="text('review.runAgain.stops')" /></p>
    <p class="muted"><AppText :text="text('review.runAgain.history')" /></p>
    <template #footer>
      <BaseButton :label="text('common.cancel')" variant="quiet" size="regular" @click="emit('close')" />
      <BaseButton :label="text('review.panel.runAgain')" variant="primary" size="regular" @click="emit('confirm')" />
    </template>
  </BaseDialog>
</template>
