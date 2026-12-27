<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseErrorMessage, BaseStatusMessage } from '#renderer/shared/ui/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { ReadFailure } from '../domain/changes.ts';
import type { PullRequestOffer } from '../domain/pull-requests.ts';
import PullRequestCard from './PullRequestCard.vue';
import { useFocusFallback } from './use-focus-fallback.ts';

// The pull request of the branch, and the button that sends the comments of the user to the agent. The bar takes no room while
// it has nothing to show.
const {
  offer,
  place,
  offerFailure,
  isAsked,
  isAsking,
  isAnswered,
  askingFailure,
  anotherFailure,
  readyCount,
  openCount,
  sentCount,
  isSending,
  failure,
} = defineProps<{
  offer: PullRequestOffer | null;
  // Where the branch is in its stack, when the project has several.
  place: Text | null;
  // Why GitHub could not be read.
  offerFailure: ReadFailure;
  // Whether the agent has the request to open the pull request, gets it now, or did it, and why it did not take it.
  isAsked: boolean;
  isAsking: boolean;
  isAnswered: boolean;
  askingFailure: ReadFailure;
  // Why the agent did not take the request for another pull request.
  anotherFailure: ReadFailure;
  // How many comments go to the agent, and how many stay, as the user still writes in them.
  readyCount: number;
  openCount: number;
  // How many comments the agent has just taken.
  sentCount: number;
  isSending: boolean;
  failure: ReadFailure;
}>();
const emit = defineEmits<{ openPullRequest: [url: string]; askForPullRequest: []; send: [] }>();

const root = useTemplateRef<HTMLElement>('root');
const hasReady = computed(() => readyCount > 0);
const sentMessage = computed(() => {
  if (hasReady.value || sentCount === 0) return null;
  return sentCount === 1 ? text('projects.changes.commentSent') : text('projects.changes.commentsSent', { count: sentCount });
});

const isShown = computed(
  () => [offerFailure.error, anotherFailure.error, offer, sentMessage.value].some((shown) => shown !== null) || hasReady.value,
);

// A button goes once the agent has the comments, or once the pull request shows. The keyboard then goes on from the bar.
useFocusFallback(root, () => root.value);
</script>

<template>
  <div ref="root" :class="['review-bar', { 'is-shown': isShown }]" tabindex="-1">
    <BaseErrorMessage :key="`read ${offerFailure.count}`" class="failure" :error="offerFailure.error" />
    <BaseErrorMessage :key="`ask ${askingFailure.count}`" class="failure" :error="offer?.kind === 'missing' ? askingFailure.error : null" />
    <BaseErrorMessage :key="`another ${anotherFailure.count}`" class="failure" :error="anotherFailure.error" />
    <BaseErrorMessage :key="`send ${failure.count}`" class="failure" :error="hasReady ? failure.error : null" />
    <PullRequestCard
      v-if="offer"
      :offer="offer"
      :place="place"
      :is-asked="isAsked"
      :is-asking="isAsking"
      :is-answered="isAnswered"
      @open="emit('openPullRequest', $event)"
      @ask="emit('askForPullRequest')"
    />
    <BaseStatusMessage :message="sentMessage" />
    <p v-if="hasReady && openCount > 0" class="open-comments">
      <AppText
        :text="openCount === 1 ? text('projects.changes.commentOpen') : text('projects.changes.commentsOpen', { count: openCount })"
      />
    </p>
    <BaseButton
      v-if="hasReady"
      :label="readyCount === 1 ? text('projects.changes.commentSend') : text('projects.changes.commentsSend', { count: readyCount })"
      variant="primary"
      :is-busy="isSending"
      @click="emit('send')"
    />
  </div>
</template>

<style scoped lang="scss">
.review-bar {
  position: relative;
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-1-5) var(--space-3);
  background: var(--bg-elevated);
}

.review-bar.is-shown {
  padding: var(--space-1-5) var(--space-3);
  border-bottom: 1px solid var(--border);
}

.review-bar:focus-visible {
  outline-offset: var(--focus-ring-offset-inset);
}

.review-bar > p {
  margin: 0;
}

// In a narrow or a zoomed window, a button writes its words on several lines rather than leave the view.
.review-bar > .button {
  max-width: 100%;
  white-space: normal;
}

// While it says nothing, the status stays in the page for the screen readers, without a gap around it.
.review-bar > p:empty {
  position: absolute;
}

// Why the agent did not take the comments takes the line above the button.
.failure {
  flex: 1 0 100%;
}

.open-comments {
  color: var(--text-muted);
  font-size: var(--font-size-sm);
}
</style>
