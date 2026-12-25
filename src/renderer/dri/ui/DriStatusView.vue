<script setup lang="ts">
import { computed } from 'vue';
import { AgentStatusMessages, useAgentStatus } from '#renderer/projects/index.ts';
import { toDriStatus } from '../domain/dri-status.ts';
import QuestionsCard from './QuestionsCard.vue';
import SpecsCard from './SpecsCard.vue';
import SummaryCard from './SummaryCard.vue';

// What the agent says of the feature that the user owns, at the top of the Dashboard tab of a DRI project. It is read each
// time the tab shows, and follows the agent. The last status stays while the agent writes a new one, or when it cannot be
// read.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();

const { status, error, failures, isBeingWritten } = useAgentStatus(projectId, 'dri-status.json', {
  toStatus: toDriStatus,
  isShown: () => isShown,
});
// The cards say that the agent wrote nothing yet when there is no status.
const shownStatus = computed(() => (status.value === null ? toDriStatus({}) : status.value));
</script>

<template>
  <div class="dashboard-stack">
    <AgentStatusMessages :error="error" :failures="failures" :is-being-written="isBeingWritten" />
    <template v-if="shownStatus">
      <SummaryCard :summary="shownStatus.summary" :updated-at="shownStatus.updatedAt" />
      <div class="dashboard-row">
        <SpecsCard :specs="shownStatus.specs" />
        <QuestionsCard :questions="shownStatus.questions" />
      </div>
    </template>
  </div>
</template>
