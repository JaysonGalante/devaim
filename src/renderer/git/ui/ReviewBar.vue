<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseErrorMessage, BaseStatusMessage } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { ReadFailure } from '../domain/changes.ts';
import { useFocusFallback } from './use-focus-fallback.ts';

// Sends the comments of the user to the agent. It takes no room while there is nothing to send, nor to say.
const { readyCount, openCount, sentCount, isSending, failure } = defineProps<{
  // How many comments go to the agent, and how many stay, as the user still writes in them.
  readyCount: number;
  openCount: number;
  // How many comments the agent has just taken.
  sentCount: number;
  isSending: boolean;
  failure: ReadFailure;
}>();
const emit = defineEmits<{ send: [] }>();

const root = useTemplateRef<HTMLElement>('root');
const hasReady = computed(() => readyCount > 0);
const sentMessage = computed(() => {
  if (hasReady.value || sentCount === 0) return null;
  return sentCount === 1 ? text('projects.changes.commentSent') : text('projects.changes.commentsSent', { count: sentCount });
});

// The button goes once the agent has the comments. The keyboard then goes on from the bar.
useFocusFallback(root, () => root.value);
</script>

<template>
  <div ref="root" :class="['review-bar', { 'is-shown': hasReady || sentMessage }]" tabindex="-1">
    <BaseErrorMessage :key="failure.count" class="failure" :error="hasReady ? failure.error : null" />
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

// Why the agent did not take the comments takes the line above the button.
.failure {
  flex: 1 0 100%;
}

.open-comments {
  color: var(--text-muted);
  font-size: var(--font-size-sm);
}
</style>
