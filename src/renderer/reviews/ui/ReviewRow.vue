<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BasePill, type ButtonHandle } from '#renderer/shared/ui/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { OpenPart, ReviewRow } from '../domain/review-list.ts';
import type { ReviewRowHandle } from './handles.ts';

// A review of a project: what it checks, how its session goes, and the buttons that run it and open its session or its
// report. Each button names its review for a screen reader, and tells which part the user opened last.
const { row, openPart } = defineProps<{
  row: ReviewRow;
  // The part of this review that is open, or null when that of another one is.
  openPart: OpenPart['part'] | null;
}>();
const emit = defineEmits<{ run: []; openSession: []; openReport: [] }>();

const sessionButton = useTemplateRef<ButtonHandle>('sessionButton');
const isRunning = computed(() => row.session === 'starting' || row.session === 'running');
const state = computed(() => {
  if (isRunning.value) return text('common.running');
  return text(row.session === 'ended' ? 'review.panel.finished' : 'review.panel.notRun');
});
const description = computed(() => {
  if (!row.isListed) return text('review.panel.skillGone');
  return text(row.review.isAvailable ? row.review.focus : 'review.panel.skillMissing');
});
const runLabel = computed(() => text(isRunning.value || row.session === 'ended' ? 'review.panel.runAgain' : 'review.panel.run'));
const nameOf = (action: Text) => text('review.panel.action', { action, review: row.review.label });
const isCurrent = (part: OpenPart['part']) => (openPart === part ? 'true' : undefined);

defineExpose({ findSessionButton: () => sessionButton.value ?? undefined } satisfies ReviewRowHandle);
</script>

<template>
  <article :class="['review-row', { 'is-selected': openPart !== null }]">
    <div class="review-text">
      <h2 class="review-title"><AppText :text="row.review.label" /></h2>
      <p class="muted"><AppText :text="description" /></p>
    </div>
    <BasePill :label="state" :tone="isRunning ? 'accent' : undefined" />
    <div class="review-actions">
      <BaseButton
        :label="runLabel"
        :aria-label="nameOf(runLabel)"
        :disabled="!row.isListed || !row.review.isAvailable"
        :is-busy="row.session === 'starting'"
        @click="emit('run')"
      />
      <BaseButton
        ref="sessionButton"
        :label="text('review.panel.session')"
        :aria-label="nameOf(text('review.panel.session'))"
        variant="quiet"
        :disabled="row.session === null"
        :aria-current="isCurrent('session')"
        @click="emit('openSession')"
      />
      <BaseButton
        :label="text('review.panel.report')"
        :aria-label="nameOf(text('review.panel.report'))"
        variant="quiet"
        :aria-current="isCurrent('report')"
        @click="emit('openReport')"
      />
    </div>
  </article>
</template>
