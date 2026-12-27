<script setup lang="ts">
import { computed, shallowReactive, shallowRef, watch } from 'vue';
import { DriDashboardView } from '#renderer/dri/index.ts';
import { ChangesView, GitTreeView } from '#renderer/git/index.ts';
import { InvestigationDashboardView } from '#renderer/investigations/index.ts';
import { MockupsView } from '#renderer/mockups/index.ts';
import { DecisionsView, InvestigationView, IssueView } from '#renderer/projects/index.ts';
import { ReviewsView } from '#renderer/reviews/index.ts';
import { BaseTabs } from '#renderer/shared/ui/index.ts';
import type { Project } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { type DocumentTabId, listDocumentTabs } from '../../domain/workspace-tabs.ts';

// The documents of a project, each in its tab: a tab is drawn the first time that it shows, then kept. The ones that read
// only while the user sees them are told so. The Mockups and the Review tabs are also told each time that they show. They
// take the focus when the user clicks the tab, but not when the project shows: the terminal beside has it.
const { project, isShown, lastShow } = defineProps<{
  project: Project;
  isShown: boolean;
  // The last time that the project was shown, a new object each time.
  lastShow: object;
}>();
const emit = defineEmits<{ agentSettingsChange: [] }>();

const tabs = computed(() => listDocumentTabs(project));
const activeTab = shallowRef<DocumentTabId>(tabs.value[0]?.id ?? 'changes');
const lastShows = shallowReactive<Partial<Record<DocumentTabId, { isFocusKept: boolean }>>>({});

watch(
  () => lastShow,
  () => {
    lastShows[activeTab.value] = { isFocusKept: true };
  },
  { immediate: true },
);

const isTabShown = (tabId: DocumentTabId) => isShown && activeTab.value === tabId;
</script>

<template>
  <BaseTabs
    v-model="activeTab"
    :tabs="tabs"
    :label="text('projects.workspace.documents')"
    @show="(tabId, options) => (lastShows[tabId] = options)"
  >
    <template #dashboard>
      <DriDashboardView v-if="project.type === 'dri'" :project-id="project.id" :is-shown="isTabShown('dashboard')" />
      <InvestigationDashboardView
        v-else
        :project-id="project.id"
        :is-shown="isTabShown('dashboard')"
        @agent-settings-change="emit('agentSettingsChange')"
      />
    </template>
    <template #investigation><InvestigationView :project-id="project.id" :is-shown="isTabShown('investigation')" /></template>
    <template #mockups>
      <MockupsView :project-id="project.id" :is-shown="isTabShown('mockups')" :last-show="lastShows.mockups ?? null" />
    </template>
    <template #issue><IssueView :project-id="project.id" :is-shown="isTabShown('issue')" /></template>
    <template #decisions><DecisionsView :project-id="project.id" :is-shown="isTabShown('decisions')" /></template>
    <template #git-tree><GitTreeView :project-id="project.id" /></template>
    <template #review>
      <ReviewsView :project-id="project.id" :is-shown="isTabShown('review')" :last-show="lastShows.review ?? null" />
    </template>
    <template #changes><ChangesView :project-id="project.id" :is-shown="isTabShown('changes')" /></template>
  </BaseTabs>
</template>
