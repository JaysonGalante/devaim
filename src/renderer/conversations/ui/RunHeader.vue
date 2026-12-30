<script setup lang="ts">
import { computed } from 'vue';
import { AppText, formatElapsedTime, useLanguage, useText } from '#renderer/shared/i18n/index.ts';
import { BaseIconButton, BaseStatusMessage } from '#renderer/shared/ui/index.ts';
import type { ConversationUsage, TodoItem } from '#shared/contract';
import { rawText, text } from '#shared/i18n/text.ts';
import { type PlanProgress, type RunState, describePlanSteps, describeProgress, describeRunState } from '../domain/run.ts';
import AgentMark from './AgentMark.vue';
import RunFacts from './RunFacts.vue';
import TodoSteps from './TodoSteps.vue';

// What the agent does, over its conversation: its state and its time, the steps of its work, and what it changes and uses. The user
// can minimize it to one line.
const { state, askedCount, time, todoList, planProgress, usage, fileCount } = defineProps<{
  state: RunState;
  // How many times the agent asked something: each one says again that it waits.
  askedCount: number;
  // How long the last work has lasted, in milliseconds. Null when there is none.
  time: number | null;
  todoList: readonly TodoItem[];
  planProgress: PlanProgress | null;
  usage: ConversationUsage;
  // How many files the branch changes.
  fileCount: number;
}>();
const emit = defineEmits<{ openChanges: [] }>();
// How many lines the branch changes.
defineSlots<{ lineCounts(): unknown; actions(): unknown }>();
const isMinimized = defineModel<boolean>('isMinimized', { required: true });
const render = useText();
const language = useLanguage();

const isTurning = computed(() => state === 'starting' || state === 'working');
const activity = computed(() => (state === 'working' || state === 'waiting' ? state : 'resting'));
const agentSteps = computed(() => todoList.map(({ title, status }) => ({ title: rawText(title), status })));
const steps = computed(() => (planProgress ? describePlanSteps(planProgress) : agentSteps.value));
const stepLabel = computed(() => text(planProgress ? 'conversations.plan.milestones' : 'conversations.run.steps'));
const stepActivity = computed(() => {
  if (planProgress === 'implementing') return 'working';
  if (planProgress === 'awaiting-approval') return 'waiting';
  return planProgress ? 'resting' : activity.value;
});
const progress = computed(() => describeProgress(steps.value, stepActivity.value !== 'resting'));
const separateTasks = computed(() => planProgress && describeProgress(agentSteps.value, activity.value !== 'resting'));
const hasFacts = computed(() => fileCount > 0 || usage.contextTokens !== null || usage.cost > 0);
const canMinimize = computed(() => steps.value.length > 0 || hasFacts.value);
</script>

<template>
  <section class="run-header" :aria-label="render(text('conversations.run.label'))">
    <div class="run-line" :class="{ 'is-minimized': isMinimized }">
      <AgentMark :is-turning="isTurning" />
      <BaseStatusMessage class="run-state" :message="describeRunState(state)" :announcement="askedCount" is-strong />
      <template v-if="isMinimized && progress">
        <TodoSteps class="line-steps" :steps="steps" :label="stepLabel" :activity="stepActivity" is-small />
        <span class="run-detail muted">
          <span aria-hidden="true"><AppText :text="progress.short" /></span>
          <span class="visually-hidden"><AppText :text="progress.label" /></span>
        </span>
      </template>
      <span v-else-if="progress" class="run-detail muted"><AppText :text="progress.label" /></span>
      <template v-if="isMinimized && separateTasks">
        <TodoSteps class="line-steps" :steps="agentSteps" :label="text('conversations.plan.agentTasks')" :activity="activity" is-small />
        <span class="run-detail muted">
          <span aria-hidden="true"><AppText :text="text('conversations.plan.tasksProgress', { progress: separateTasks.short })" /></span>
          <span class="visually-hidden">
            <AppText :text="text('conversations.plan.tasksProgress', { progress: separateTasks.label })" />
          </span>
        </span>
      </template>
      <span v-if="time !== null" class="run-detail run-time muted"><AppText :text="formatElapsedTime(time, language)" /></span>
      <slot name="actions" />
      <RunFacts
        v-if="isMinimized && hasFacts"
        class="line-end"
        :file-count="fileCount"
        :usage="usage"
        is-short
        @open-changes="emit('openChanges')"
      />
      <BaseIconButton
        v-if="canMinimize"
        class="line-end"
        size="small"
        :icon="isMinimized ? 'chevron-down' : 'chevron-up'"
        :label="text(isMinimized ? 'conversations.run.expand' : 'conversations.run.minimize')"
        @click="isMinimized = !isMinimized"
      />
    </div>
    <template v-if="!isMinimized">
      <TodoSteps v-if="steps.length > 0" :steps="steps" :label="stepLabel" :activity="stepActivity" />
      <template v-if="planProgress && agentSteps.length > 0">
        <span class="run-detail muted"><AppText :text="text('conversations.plan.agentTasks')" /></span>
        <TodoSteps :steps="agentSteps" :label="text('conversations.plan.agentTasks')" :activity="activity" />
      </template>
      <RunFacts v-if="hasFacts" :file-count="fileCount" :usage="usage" :is-short="false" @open-changes="emit('openChanges')">
        <template #lineCounts><slot name="lineCounts" /></template>
      </RunFacts>
    </template>
  </section>
</template>

<style scoped lang="scss">
.run-header {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-4);
  border-bottom: 1px solid var(--border);
  container-type: inline-size;
}

.run-line {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
  align-items: center;
  min-height: var(--control-height-sm);
}

.run-state {
  margin: 0;
}

.run-detail {
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
}

.run-detail::before {
  content: '·';
  margin-right: var(--space-2);
}

.line-steps + .run-detail::before {
  content: none;
}

.line-end {
  margin-left: auto;
}

.line-end + .line-end {
  margin-left: 0;
}

// Minimized, it stays on one line: what counts the least goes first in a narrow panel. The user finds it as they expand it.
@container (max-width: 480px) {
  .is-minimized > .line-steps {
    display: none;
  }
}

@container (max-width: 420px) {
  .is-minimized > .run-time {
    display: none;
  }
}
</style>
