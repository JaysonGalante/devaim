<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue';
import { LineCounts, useChangesSummary } from '#renderer/git/index.ts';
import type { Conversation, Project } from '#shared/contract';
import { EMPTY_CONVERSATION } from '#shared/conversation-changes.ts';
import { useMinimizedRun } from '../application/use-minimized-run.ts';
import { useRunTime } from '../application/use-run-time.ts';
import type { AgentState } from '../domain/agent-start.ts';
import { type PlanProgress, findRunState } from '../domain/run.ts';
import RunHeader from './RunHeader.vue';

// The header of the Agent tab, for one project.
const {
  project,
  agent,
  conversation: opened,
  planProgress,
  isShown,
} = defineProps<{
  project: Project;
  agent: AgentState;
  // Null until it is open.
  conversation: Conversation | null;
  planProgress: PlanProgress | null;
  isShown: boolean;
}>();
const emit = defineEmits<{ openChanges: [] }>();

const conversation = computed(() => opened ?? EMPTY_CONVERSATION);
// The same value until it changes, so that a word of the agent does not set up the reads again.
const isWorking = computed(() => conversation.value.isWorking);
const isMinimized = useMinimizedRun(project.id);
const changes = useChangesSummary(() => project, { isShown: () => isShown, isWorking: () => isWorking.value });
const time = useRunTime(
  () => conversation.value.lastRun,
  () => isShown,
);

const state = computed(() => findRunState(agent, conversation.value));

// Each request says again that the agent waits, in the same words.
const askedCount = shallowRef(0);
watch(
  () => conversation.value.requests[0]?.id,
  (id) => {
    if (id !== undefined) askedCount.value += 1;
  },
);
</script>

<template>
  <RunHeader
    v-model:is-minimized="isMinimized"
    :state="state"
    :asked-count="askedCount"
    :time="time"
    :todo-list="conversation.todoList"
    :plan-progress="planProgress"
    :usage="conversation.usage"
    :file-count="changes?.fileCount ?? 0"
    @open-changes="emit('openChanges')"
  >
    <template #actions><slot name="actions" /></template>
    <template #lineCounts><LineCounts v-if="changes" :lines="changes.lines" /></template>
  </RunHeader>
</template>
