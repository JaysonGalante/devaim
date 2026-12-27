<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BasePill } from '#renderer/shared/ui/index.ts';
import type { Text } from '#shared/i18n/text.ts';
import { describeEntryState } from '../domain/branch-list.ts';
import type { BranchEntry } from '../domain/project-branches.ts';

// A branch on one line: the number and the title of its pull request, or its name, then what there is to know of it, and its state.
const { entry, facts = null } = defineProps<{ entry: BranchEntry; facts?: Text | null }>();

const state = computed(() => describeEntryState(entry));
</script>

<template>
  <span class="branch-line">
    <span v-if="entry.pullRequest" class="branch-name" :title="entry.pullRequest.title"
      ><span class="branch-number">{{ `#${entry.pullRequest.number}` }}</span> {{ entry.pullRequest.title }}</span
    >
    <span v-else class="branch-name mono" :title="entry.label">{{ entry.label }}</span
    >{{ ' ' }} <span v-if="facts" class="branch-facts"><AppText :text="facts" /></span>{{ ' ' }}
    <BasePill v-if="state" :label="state.label" :tone="state.tone" />
  </span>
</template>

<style scoped lang="scss">
// As high with a state as without one: no line moves when it comes. In a narrow place, the facts are cut first: the state always shows.
.branch-line {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  height: var(--control-height-md);
  overflow: hidden;
}

.branch-name {
  flex: 1 0 10ch;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: var(--control-height-md);
  white-space: nowrap;
}

.branch-name.mono {
  font-size: var(--font-size-sm);
}

.branch-number {
  color: var(--text-muted);
  font-weight: var(--font-weight-regular);
}

.branch-facts {
  flex: 0 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-muted);
  font-weight: var(--font-weight-regular);
  font-size: var(--font-size-xs);
}
</style>
