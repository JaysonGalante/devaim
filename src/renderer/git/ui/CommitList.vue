<script setup lang="ts">
import { useId, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseSubsectionHeader } from '#renderer/shared/ui/index.ts';
import type { BranchCommit } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import CommitItem from './CommitItem.vue';
import { useKeptFocus } from './use-kept-focus.ts';

// The commits of a branch, newest last. hasOlderCommits tells that the branch has more of them than the list.
const { commits, commentCounts, chosen, hasOlderCommits } = defineProps<{
  commits: readonly BranchCommit[];
  // How many comments the user wrote in each commit, by its hash.
  commentCounts: ReadonlyMap<string, number>;
  chosen: BranchCommit | undefined;
  hasOlderCommits: boolean;
}>();
const emit = defineEmits<{ choose: [commit: BranchCommit] }>();

const titleId = useId();
const list = useTemplateRef<HTMLElement>('list');

useKeptFocus(list);
</script>

<template>
  <section class="commits">
    <BaseSubsectionHeader
      class="commits-header"
      :title="text('projects.changes.commits')"
      :title-id="titleId"
      :title-level="2"
      :count="commits.length"
    />
    <p v-if="hasOlderCommits" class="commits-note"><AppText :text="text('projects.changes.latestCommits', { count: commits.length })" /></p>
    <ul ref="list" class="commit-list" tabindex="-1" :aria-labelledby="titleId">
      <li v-for="commit in commits" :key="commit.hash">
        <CommitItem
          :commit="commit"
          :comment-count="commentCounts.get(commit.hash) ?? 0"
          :is-chosen="commit === chosen"
          @choose="emit('choose', commit)"
        />
      </li>
    </ul>
  </section>
</template>

<style scoped lang="scss">
.commits {
  overflow-y: auto;
}

.commits-header {
  padding: var(--space-2-5) var(--space-3) var(--space-1);
}

.commits-note {
  margin: 0;
  padding: 0 var(--space-3) var(--space-1);
  color: var(--text-muted);
  font-size: var(--font-size-xs);
}

.commit-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
