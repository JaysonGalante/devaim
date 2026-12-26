<script setup lang="ts">
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseIcon } from '#renderer/shared/ui/index.ts';
import { describeCommentCount } from '../domain/review-comments.ts';

// How many comments the user wrote in a file of the list.
const { count } = defineProps<{ count: number }>();

const render = useText();
</script>

<template>
  <span class="comment-count" role="img" :aria-label="render(describeCommentCount(count))" :title="render(describeCommentCount(count))">
    <BaseIcon name="comment" />{{ count }}
  </span>
</template>

<style scoped lang="scss">
.comment-count {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--space-0-5);
  color: var(--text-muted);
  font-size: var(--font-size-xs);
}
</style>
