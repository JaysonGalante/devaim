<script setup lang="ts">
import { computed } from 'vue';
import { AppText, useRelativeTime } from '#renderer/shared/i18n/index.ts';
import type { BranchCommit } from '#shared/contract';
import { countCommitLines, hasLines } from '../domain/changes-views.ts';
import { describeCommentCount } from '../domain/review-comments.ts';
import LineCounts from './LineCounts.vue';

// A commit of the list: its hash and its subject, then who wrote it, when, its lines added and removed, and its comments.
const { commit, commentCount, isChosen } = defineProps<{ commit: BranchCommit; commentCount: number; isChosen: boolean }>();
const emit = defineEmits<{ choose: [] }>();

const lines = computed(() => countCommitLines(commit));
const age = useRelativeTime(() => commit.authoredAt, 'short');
</script>

<template>
  <button
    type="button"
    :class="['commit-item', { 'is-selected': isChosen }]"
    :data-item="commit.hash"
    :aria-current="isChosen || undefined"
    @click="emit('choose')"
  >
    <span class="commit-title"
      ><span class="commit-hash">{{ commit.shortHash }}</span> {{ commit.subject }}</span
    >{{ ' ' }}
    <span class="commit-facts"
      >{{ commit.author }} · <AppText v-if="age" :text="age" /><template v-if="hasLines(lines)"> · <LineCounts :lines="lines" /></template
      ><template v-if="commentCount > 0"> · <AppText :text="describeCommentCount(commentCount)" /></template
    ></span>
  </button>
</template>

<style scoped lang="scss">
@use './list-item' as *;

.commit-item {
  @include list-item;

  display: flex;
  flex-direction: column;
  gap: var(--space-0-5);
  padding: var(--space-1-5) var(--space-3);
  font: inherit;
  font-size: var(--font-size-sm);
  overflow-wrap: anywhere;
}

.commit-hash {
  color: var(--warning);
  font-family: var(--font-mono);
}

.commit-facts {
  color: var(--text-muted);
  font-size: var(--font-size-xs);
}
</style>
