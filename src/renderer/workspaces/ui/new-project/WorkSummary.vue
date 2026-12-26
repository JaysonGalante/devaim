<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BasePill } from '#renderer/shared/ui/index.ts';
import type { Issue, ProjectType } from '#shared/contract';
import { describeWorkSource } from '../../domain/work-choice.ts';

// The issue that a new project starts from, on one line: where it comes from, its title and its labels, with a dot in the
// color of the type chosen. The labels that have no room are left out for the eyes only.
const { issue, type } = defineProps<{ issue: Issue; type: ProjectType | null }>();

const source = computed(() => describeWorkSource(issue));
</script>

<template>
  <div class="work-summary">
    <span :class="['type-marker', type && `type-${type}`]"></span>
    <span v-if="source" class="summary-source"><AppText :text="source" /> ·</span>
    <h3 class="summary-title" :title="issue.title">{{ issue.title }}</h3>
    <span v-if="issue.labels.length > 0" class="summary-labels"
      ><BasePill v-for="(label, index) in issue.labels" :key="index" :label="label"
    /></span>
  </div>
</template>

<style scoped lang="scss">
.work-summary {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.summary-source {
  flex: none;
  color: var(--text-muted);
}

.summary-title {
  overflow: hidden;
  font-size: var(--font-size-md);
  text-overflow: ellipsis;
  white-space: nowrap;
}

// One line high: a label that does not fit goes to the next line, out of sight.
.summary-labels {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  gap: var(--space-1-5);
  max-width: 40%;
  height: 20px;
  overflow: hidden;
}
</style>
