<script setup lang="ts">
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseLinkButton } from '#renderer/shared/ui/index.ts';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import { type ReviewComment, describeCommentTitle } from '../domain/review-comments.ts';

// A comment of the user for the agent. place is its line in words, and textId the id of its title and its words, which
// describe that line.
const { comment, place, textId } = defineProps<{ comment: ReviewComment; place: Text; textId: string }>();
const emit = defineEmits<{ edit: []; delete: [] }>();

const render = useText();
</script>

<template>
  <article class="comment" :aria-label="render(joinTexts([text('projects.changes.yourComment'), place], ', '))">
    <div class="comment-actions">
      <BaseLinkButton :label="text('common.edit')" :aria-label="text('projects.changes.commentEdit', { place })" @click="emit('edit')" />
      <BaseLinkButton
        :label="text('common.delete')"
        :aria-label="text('projects.changes.commentDelete', { place })"
        @click="emit('delete')"
      />
    </div>
    <div :id="textId">
      <p class="comment-title"><AppText :text="describeCommentTitle(comment)" /></p>
      <p class="comment-text">{{ comment.text }}</p>
    </div>
  </article>
</template>

<style scoped lang="scss">
.comment {
  padding: var(--space-2) var(--space-2-5);
}

.comment-actions {
  display: flex;
  float: right;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2-5);
  margin-left: var(--space-2-5);
  font-size: var(--font-size-xs);
}

.comment-title {
  margin: 0;
  color: var(--text-muted);
  font-size: var(--font-size-xs);
}

.comment-text {
  clear: right;
  margin: var(--space-1) 0 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
