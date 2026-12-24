<script setup lang="ts">
import { computed, useId } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseEmptyState, BaseErrorMessage, BaseToolbar } from '#renderer/shared/ui/index.ts';
import type { ReviewSummary } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import type { OpenPart, ReviewRow as Row } from '../domain/review-list.ts';
import type { ReviewRowHandle, ReviewsPanelHandle } from './handles.ts';
import ReviewRow from './ReviewRow.vue';

// The reviews of a project, over the session or the report that the user opened last, which the slot holds. Why the
// reviews cannot be read shows above the list, which stays.
const { rows, isRead, error, failures, open } = defineProps<{
  rows: readonly Row[];
  isRead: boolean;
  error: unknown;
  failures: number;
  open: OpenPart | null;
}>();
const emit = defineEmits<{ run: [review: ReviewSummary]; openSession: [review: ReviewSummary]; openReport: [review: ReviewSummary] }>();
defineSlots<{ default(): unknown }>();

const render = useText();
const titleId = useId();
const title = computed(() => (rows.length > 0 ? text('review.panel.titleWithCount', { count: rows.length }) : text('review.panel.title')));
const rowHandles = new Map<string, ReviewRowHandle>();

function keepRow(reviewId: string, handle: ReviewRowHandle | null): void {
  if (handle) rowHandles.set(reviewId, handle);
  else rowHandles.delete(reviewId);
}

defineExpose({ findSessionButton: (reviewId) => rowHandles.get(reviewId)?.findSessionButton() } satisfies ReviewsPanelHandle);
</script>

<template>
  <div class="review-panel">
    <BaseToolbar :title="title" :title-id="titleId">
      <span class="muted"><AppText :text="text('review.panel.sessionHint')" /></span>
    </BaseToolbar>
    <BaseErrorMessage :key="failures" :error="error" />
    <div class="review-list" role="region" :aria-labelledby="titleId">
      <BaseEmptyState v-if="isRead && rows.length === 0" :message="text('review.panel.empty')" />
      <ReviewRow
        v-for="row in rows"
        :key="row.review.id"
        :ref="(handle) => keepRow(row.review.id, handle as ReviewRowHandle | null)"
        :row="row"
        :open-part="open?.review.id === row.review.id ? open.part : null"
        @run="emit('run', row.review)"
        @open-session="emit('openSession', row.review)"
        @open-report="emit('openReport', row.review)"
      />
    </div>
    <div class="review-viewer" role="region" :aria-label="render(text('review.panel.viewerLabel'))">
      <BaseEmptyState v-if="open === null" :message="text('review.panel.intro')" />
      <slot />
    </div>
  </div>
</template>
