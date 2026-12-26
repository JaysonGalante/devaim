<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { DiffLine } from '../domain/diff-lines.ts';
import { type CommentAction, type ReviewComment as Comment, describeCommentedLine } from '../domain/review-comments.ts';
import CommentEditor from './CommentEditor.vue';
import ReviewComment from './ReviewComment.vue';

// A comment in a diff, or its editor while the user writes in it. Once its line is gone, it says which line it was.
const { comment, line, textId } = defineProps<{
  comment: Comment;
  // The line it is on in this diff. Undefined once it is gone.
  line: DiffLine | undefined;
  textId: string;
}>();
const emit = defineEmits<{ act: [action: CommentAction] }>();

const place = computed(() => describeCommentedLine(comment, (comment.line.kind === 'removed' ? line?.oldNumber : line?.newNumber) ?? null));

function act(kind: 'edit' | 'cancel' | 'save' | 'delete'): void {
  emit('act', { kind, id: comment.id });
}
</script>

<template>
  <div class="diff-comment">
    <p v-if="!line" class="gone-line">
      <AppText :text="text('projects.changes.lineGone')" /> <code :title="comment.line.text">{{ comment.line.text.trim() }}</code>
    </p>
    <CommentEditor
      v-if="comment.draft !== null"
      :comment="comment"
      :place="place"
      @write="emit('act', { kind: 'write', id: comment.id, draft: $event })"
      @cancel="act('cancel')"
      @save="act('save')"
    />
    <ReviewComment v-else :comment="comment" :place="place" :text-id="textId" @edit="act('edit')" @delete="act('delete')" />
  </div>
</template>

<style scoped lang="scss">
.diff-comment {
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-lg);
  background: var(--bg-elevated);
  font-family: var(--font-ui);
  font-size: var(--font-size-md);
  line-height: var(--line-height-normal);
}

.gone-line {
  margin: 0;
  overflow: hidden;
  padding: var(--space-1-5) var(--space-2-5);
  border-bottom: 1px solid var(--border);
  color: var(--text-muted);
  font-size: var(--font-size-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gone-line code {
  color: var(--text);
  font-family: var(--font-mono);
}
</style>
