<script setup lang="ts">
import { shallowRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseDialog, BaseErrorMessage } from '#renderer/shared/ui/index.ts';
import { MarkdownView } from '#renderer/shared/widgets/index.ts';
import { text } from '#shared/i18n/text.ts';

const { sessionId, hasPlan, canSend, isQueued, wasApproved, readPlan, sendApproval } = defineProps<{
  sessionId: string | null;
  hasPlan: boolean;
  canSend: boolean;
  isQueued: boolean;
  wasApproved: boolean;
  readPlan: () => Promise<string | null>;
  sendApproval: (sessionId: string, reviewedPlan: string) => Promise<void>;
}>();
const emit = defineEmits<{ openLink: [url: string] }>();
const review = shallowRef<{ markdown: string; sessionId: string } | null>(null);
const isReading = shallowRef(false);
const isSending = shallowRef(false);
const error = shallowRef<unknown>(null);

async function openReview(): Promise<void> {
  if (!sessionId || isReading.value) return;
  const reviewedSession = sessionId;
  error.value = null;
  isReading.value = true;
  try {
    const markdown = await readPlan();
    if (markdown) review.value = { markdown, sessionId: reviewedSession };
  } catch (failure) {
    error.value = failure;
  } finally {
    isReading.value = false;
  }
}

function closeReview(): void {
  if (!isSending.value) {
    review.value = null;
    error.value = null;
  }
}

async function approve(): Promise<void> {
  const snapshot = review.value;
  if (!snapshot || isSending.value) return;
  error.value = null;
  isSending.value = true;
  try {
    await sendApproval(snapshot.sessionId, snapshot.markdown);
    review.value = null;
  } catch (failure) {
    error.value = failure;
  } finally {
    isSending.value = false;
  }
}
</script>

<template>
  <BaseButton
    v-if="hasPlan && sessionId"
    :label="text('conversations.plan.review')"
    :is-busy="isReading"
    variant="quiet"
    @click="openReview"
  />
  <BaseErrorMessage v-if="!review" :error="error" />
  <BaseDialog v-if="review" :open="true" :title="text('conversations.plan.review')" :is-busy="isSending" @update:open="closeReview">
    <BaseErrorMessage :error="error" />
    <MarkdownView :markdown="review.markdown" :heading-offset="1" are-images-links @open-link="emit('openLink', $event)" />
    <h2><AppText :text="text('conversations.plan.source')" /></h2>
    <pre class="plan-source"><code v-text="review.markdown" /></pre>
    <template #footer>
      <BaseButton :label="text('common.cancel')" :disabled="isSending" variant="quiet" @click="closeReview" />
      <BaseButton
        v-if="canSend"
        :label="text(isQueued ? 'conversations.plan.resume' : wasApproved ? 'conversations.plan.retry' : 'conversations.plan.approve')"
        :is-busy="isSending"
        variant="primary"
        @click="approve"
      />
    </template>
  </BaseDialog>
</template>

<style scoped lang="scss">
.plan-source {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
