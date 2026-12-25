<script setup lang="ts">
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import { ProjectConnectorsView } from '#renderer/agents/index.ts';
import { AgentStatusMessages } from '#renderer/projects/index.ts';
import { useFixImplementation } from '../application/use-fix-implementation.ts';
import { useInvestigation } from '../application/use-investigation.ts';
import type { InvestigationFix } from '../domain/investigation-status.ts';
import FixDialog from './FixDialog.vue';
import InvestigationDashboard from './InvestigationDashboard.vue';
import type { InvestigationDashboardHandle } from './handles.ts';

// The Dashboard tab of a bug project. The workspace mounts it the first time the tab shows, and keeps it until it closes.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();
// agentSettingsChange tells that the user changed what the agent takes only when it restarts.
const emit = defineEmits<{ agentSettingsChange: [] }>();

const { status, isBeingWritten, error, failures, openLink } = useInvestigation(projectId, () => isShown);
const { chosenFixId, isSending, failure, implement } = useFixImplementation(projectId);
const dashboard = useTemplateRef<InvestigationDashboardHandle>('dashboard');
const fixes = computed(() => status.value?.fixes ?? []);
// The fix of the dialog, as the agent last wrote it.
const openFix = shallowRef<InvestigationFix | null>(null);
const isOpenFixRemoved = computed(() => openFix.value !== null && !fixes.value.includes(openFix.value));

watch(fixes, (next) => {
  openFix.value = next.find(({ key }) => key === openFix.value?.key) ?? openFix.value;
});

function implementOpenFix(): void {
  const fix = openFix.value;
  openFix.value = null;
  if (fix) implement(fix);
}

// The button that opened the dialog may be gone with its fix. The focus falls to the page once the dialog is gone too.
async function giveFocusBack(): Promise<void> {
  await nextTick();
  if (document.activeElement === document.body) dashboard.value?.focusFixes();
}
</script>

<template>
  <InvestigationDashboard
    ref="dashboard"
    :status="status"
    :chosen-fix-id="chosenFixId"
    :is-sending="isSending"
    :sending-failure="failure"
    @open-details="openFix = $event"
    @implement="implement"
  >
    <template #messages>
      <AgentStatusMessages :error="error" :failures="failures" :is-being-written="isBeingWritten" />
    </template>
    <template #connectors>
      <ProjectConnectorsView :project-id="projectId" :is-shown="isShown" @change="emit('agentSettingsChange')" />
    </template>
  </InvestigationDashboard>
  <FixDialog
    v-if="openFix"
    :fix="openFix"
    :is-chosen="openFix.id === chosenFixId"
    :is-removed="isOpenFixRemoved"
    :is-sending="isSending"
    @implement="implementOpenFix"
    @close="openFix = null"
    @closed="giveFocusBack"
    @open-link="openLink"
  />
</template>
