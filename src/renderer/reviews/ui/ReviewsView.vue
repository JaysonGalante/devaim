<script setup lang="ts">
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import type { ReviewSummary } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { FUNCTIONAL_REVIEW_ID } from '#shared/review-report.ts';
import { useReviews } from '../application/use-reviews.ts';
import {
  type OpenPart,
  type ReviewSession,
  type SessionState,
  changeSession,
  findSession,
  listReviewRows,
  startSession,
} from '../domain/review-list.ts';
import FunctionalReviewReportView from './FunctionalReviewReportView.vue';
import ReviewReportView from './ReviewReportView.vue';
import ReviewSessionView from './ReviewSessionView.vue';
import ReviewsPanel from './ReviewsPanel.vue';
import RunAgainDialog from './RunAgainDialog.vue';
import type { ReviewSessionHandle, ReviewsPanelHandle } from './handles.ts';

// The Review tab of a feature project. The workspace mounts it the first time the tab shows, and keeps it until it closes.
// The sessions go on until then, whatever the user opens.
const { projectId, isShown, lastShow } = defineProps<{
  projectId: string;
  isShown: boolean;
  // The last time that the tab was shown, a new object each time. isFocusKept leaves the focus where it is. item is the id of the
  // review whose session opens, when the window asks for one, such as one that waits for the user.
  lastShow: { readonly isFocusKept?: boolean; readonly item?: string | null } | null;
}>();

const { reviews, error, failures, readAgain } = useReviews(projectId);
const sessions = shallowRef<readonly ReviewSession[]>([]);
const open = shallowRef<OpenPart | null>(null);
const askedReview = shallowRef<ReviewSummary | null>(null);
const panel = useTemplateRef<ReviewsPanelHandle>('panel');
const sessionHandles = new Map<string, ReviewSessionHandle>();

const rows = computed(() => listReviewRows(reviews.value ?? [], sessions.value));
const openReport = computed(() => (open.value?.part === 'report' ? open.value.review : null));

watch(
  () => lastShow,
  (show) => {
    void readAgain();
    const asked = show?.item ? findSession(sessions.value, show.item) : undefined;
    if (asked) void showSession(asked.review);
    else if (show && !show.isFocusKept) focusOpenSession();
  },
  { flush: 'post' },
);

const nameReport = (review: ReviewSummary) => text('review.panel.reportTitle', { review: review.label });

function keepSession(reviewId: string, handle: ReviewSessionHandle | null): void {
  if (handle) sessionHandles.set(reviewId, handle);
  else sessionHandles.delete(reviewId);
}

function focusOpenSession(): void {
  if (open.value?.part === 'session') sessionHandles.get(open.value.review.id)?.focus();
}

// The question before a review runs again goes with the session that it would stop.
function followSession(reviewId: string, state: SessionState): void {
  sessions.value = changeSession(sessions.value, reviewId, state);
  if (askedReview.value?.id === reviewId) askedReview.value = null;
}

function askToRun(review: ReviewSummary): void {
  const state = findSession(sessions.value, review.id)?.state;
  if (state === 'running') askedReview.value = review;
  else if (state !== 'starting') void run(review);
}

function confirmRunAgain(): void {
  const review = askedReview.value;
  askedReview.value = null;
  if (review) void run(review);
}

async function run(review: ReviewSummary): Promise<void> {
  sessions.value = startSession(sessions.value, review);
  open.value = { review, part: 'session' };
  // The terminal of the session is drawn on the next tick.
  await nextTick();
  await sessionHandles.get(review.id)?.run();
}

async function showSession(review: ReviewSummary): Promise<void> {
  open.value = { review, part: 'session' };
  await nextTick();
  focusOpenSession();
}
</script>

<template>
  <ReviewsPanel
    ref="panel"
    :rows="rows"
    :is-read="reviews !== undefined"
    :error="error"
    :failures="failures"
    :open="open"
    @run="askToRun"
    @open-session="showSession"
    @open-report="(review) => (open = { review, part: 'report' })"
  >
    <ReviewSessionView
      v-for="{ review } in sessions"
      v-show="open?.part === 'session' && open.review.id === review.id"
      :key="review.id"
      :ref="(handle) => keepSession(review.id, handle as ReviewSessionHandle | null)"
      :project-id="projectId"
      :review-id="review.id"
      :find-previous-control="() => panel?.findSessionButton(review.id)"
      @state-change="followSession(review.id, $event)"
    />
    <template v-if="openReport">
      <FunctionalReviewReportView
        v-if="openReport.id === FUNCTIONAL_REVIEW_ID"
        :project-id="projectId"
        :title="nameReport(openReport)"
        :is-shown="isShown"
      />
      <ReviewReportView
        v-else
        :key="openReport.id"
        :project-id="projectId"
        :review-id="openReport.id"
        :title="nameReport(openReport)"
        :is-shown="isShown"
      />
    </template>
  </ReviewsPanel>
  <RunAgainDialog v-if="askedReview" :review="askedReview" @confirm="confirmRunAgain" @close="askedReview = null" />
</template>
