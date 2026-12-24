<script setup lang="ts">
import { computed } from 'vue';
import { formatRelativeTime, useLanguage } from '#renderer/shared/i18n/index.ts';
import { BaseBanner, BaseButton, BaseLinkButton, BaseToolbar } from '#renderer/shared/ui/index.ts';
import type { PublishedComment } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';

// The report of the functional review. Its bar switches between the page and the editor, which the slot holds, and publishes
// the report. Under the bar are the comment posted last, and why something failed.
const { title, isEditing, hasReport, isPublishable, isPublishing, comment, readAt, publishError, readError, readFailures } = defineProps<{
  title: Text;
  isEditing: boolean;
  hasReport: boolean;
  isPublishable: boolean;
  isPublishing: boolean;
  comment: PublishedComment | null;
  // When the comment was last read: how long ago it was posted counts from then.
  readAt: number;
  publishError: unknown;
  readError: unknown;
  // The same read error is said again when this changes.
  readFailures: number;
}>();
const emit = defineEmits<{ edit: []; preview: []; publish: [] }>();
defineSlots<{ default(): unknown }>();

const language = useLanguage();
const publishLabel = computed(() => {
  if (isPublishing) return text('review.report.publishing');
  return text(comment ? 'review.report.update' : 'review.report.publish');
});
const lastPublished = computed(
  () => comment && text('review.report.lastPublished', { time: formatRelativeTime(comment.publishedAt, language, readAt) }),
);

function switchMode(): void {
  if (isEditing) emit('preview');
  else emit('edit');
}
</script>

<template>
  <div class="doc-panel">
    <BaseToolbar :title="title">
      <BaseButton
        :label="text(isEditing ? 'review.report.preview' : 'common.edit')"
        :disabled="!isEditing && !hasReport"
        :is-busy="isPublishing"
        @click="switchMode"
      />
      <BaseButton
        v-if="isPublishable"
        :label="publishLabel"
        variant="primary"
        :disabled="!hasReport"
        :is-busy="isPublishing"
        :aria-busy="isPublishing || undefined"
        @click="emit('publish')"
      />
    </BaseToolbar>
    <BaseBanner :message="lastPublished">
      <template #actions>
        <BaseLinkButton :label="text('review.report.openComment')" :href="comment?.url" />
      </template>
    </BaseBanner>
    <BaseBanner :message="publishError === null ? null : describeError(publishError)" tone="danger" />
    <BaseBanner :key="readFailures" :message="readError === null ? null : describeError(readError)" tone="danger" />
    <slot />
  </div>
</template>
