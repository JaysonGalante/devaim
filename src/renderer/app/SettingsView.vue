<script setup lang="ts">
import { type QueryClient, useQueryClient } from '@tanstack/vue-query';
import { computed, nextTick, onMounted, reactive, useTemplateRef, watch } from 'vue';
import {
  ConnectorsView,
  LanguageAndAgentsView,
  LocalModelsView,
  ModelProvidersView,
  SessionHistoryView,
  readConnectorsAgain,
  readModelProvidersAgain,
  readOllamaStatusAgain,
  readSessionHistoryAgain,
  useModelRefresh,
} from '#renderer/agents/index.ts';
import { CodeViewerThemesView } from '#renderer/code-viewer-themes/index.ts';
import { MemoriesView, readMemoriesAgain } from '#renderer/memories/index.ts';
import { ImportView, readImportScanAgain } from '#renderer/migration/index.ts';
import { QuickPromptHistoryView } from '#renderer/quick-prompts/index.ts';
import { AccountsView, AppearanceView, NotificationsView, RepositoriesView, readAccountsAgain } from '#renderer/settings/index.ts';
import { BaseSectionedLayout, BaseTabs, BaseViewHeader, type SectionedLayoutHandle } from '#renderer/shared/ui/index.ts';
import { SkillsView, readCoreSkillsAgain } from '#renderer/skills/index.ts';
import { AboutView, readUpdateStateAgain } from '#renderer/updates/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { ViewShow } from './selection.ts';
import {
  ACCOUNTS_TABS,
  AGENT_TABS,
  type AccountsTabId,
  type AgentTabId,
  MODELS_TABS,
  type ModelsTabId,
  SETTINGS_GROUPS,
  type SettingsGroupId,
  type SettingsSectionId,
  createInitialGroupSections,
  findSettingsGroup,
  resolveSettingsSection,
} from './settings-navigation.ts';

// Settings: its 7-group navigation, in-page sub-tabs for multi-screen groups, and its sections, each a screen of the
// context of its data. It is in app/, the layer that puts the contexts together: most of these contexts import
// settings/, which so cannot import their screens.
// The shell still holds the canonical section id (13 ids) so deep links and saved state keep working across the
// consolidated sidebar. lastShow is a new object each time the shell shows it, the section shown before included.
const { section, lastShow } = defineProps<{ section: string | null; lastShow: ViewShow }>();
const emit = defineEmits<{ 'update:section': [sectionId: SettingsSectionId]; openPrompt: [promptId: string] }>();

// What each section reads again each time it shows, as it changes without telling devaim: the tools and the services
// of the accounts, Ollama, the configs of OpenCode and of Claude Code, the memories the agents write, the sessions, and
// the skills of a repository. About reads the state of the updates, so that "Checked 2 hours ago" counts from the show.
// The first time a section shows, this marks data that no screen reads yet, and the section reads it once as it mounts.
const READS_ON_SHOW: Partial<Record<SettingsSectionId, (queryClient: QueryClient) => Promise<void>>> = {
  accounts: readAccountsAgain,
  providers: readModelProvidersAgain,
  'local-models': readOllamaStatusAgain,
  connectors: readConnectorsAgain,
  memories: readMemoriesAgain,
  history: readSessionHistoryAgain,
  skills: readCoreSkillsAgain,
  import: readImportScanAgain,
  about: readUpdateStateAgain,
};

const queryClient = useQueryClient();
const refreshModels = useModelRefresh();
const layout = useTemplateRef<SectionedLayoutHandle>('layout');
const lastSectionByGroup = reactive(createInitialGroupSections());
const selected = computed<SettingsSectionId>({
  get: () => resolveSettingsSection(section),
  set: (sectionId) => {
    if (sectionId !== selected.value) emit('update:section', sectionId);
  },
});
const selectedGroup = computed<SettingsGroupId>({
  get: () => findSettingsGroup(selected.value),
  set: (groupId) => {
    selected.value = lastSectionByGroup[groupId];
  },
});
const modelsTab = computed<ModelsTabId>({
  get: () => lastSectionByGroup.models as ModelsTabId,
  set: (tabId) => {
    selected.value = tabId;
  },
});
const agentTab = computed<AgentTabId>({
  get: () => lastSectionByGroup.agent as AgentTabId,
  set: (tabId) => {
    selected.value = tabId;
  },
});
const accountsTab = computed<AccountsTabId>({
  get: () => lastSectionByGroup.accounts as AccountsTabId,
  set: (tabId) => {
    selected.value = tabId;
  },
});

let lastShownGroup: SettingsGroupId | null = null;
let lastShownSection: SettingsSectionId | null = null;

watch(
  [selected, () => lastShow],
  ([sectionId, nextShow], [previousSectionId, previousShow]) => {
    lastSectionByGroup[findSettingsGroup(sectionId)] = sectionId;
    if (sectionId !== previousSectionId || nextShow !== previousShow) readAgain(sectionId);
    lastShownSection = sectionId;
    if (previousSectionId !== undefined && sectionId !== previousSectionId) {
      void nextTick(() => layout.value?.scrollContentToTop());
    }
  },
  { immediate: true },
);
onMounted(focusNavigationIfAsked);
watch(() => lastShow, focusNavigationIfAsked);

function handleGroupShow(groupId: SettingsGroupId): void {
  if (lastShownGroup === groupId) readAgain(selected.value);
  lastShownGroup = groupId;
}

function handleTabShow(tabId: SettingsSectionId): void {
  if (lastShownSection === tabId) readAgain(tabId);
}

function readAgain(sectionId: SettingsSectionId): void {
  void READS_ON_SHOW[sectionId]?.(queryClient);
  // A sign-in made outside devaim changes the models too.
  if (sectionId === 'providers') refreshModels();
}

function focusNavigationIfAsked(): void {
  if (lastShow.takesFocus) layout.value?.focusSection(selectedGroup.value);
}

function openAccounts(): void {
  selected.value = 'accounts';
  layout.value?.focusSection('accounts');
}
</script>

<template>
  <BaseSectionedLayout
    ref="layout"
    v-model="selectedGroup"
    :sections="SETTINGS_GROUPS"
    :nav-label="text('settings.view.navLabel')"
    @show="handleGroupShow"
  >
    <template #header><BaseViewHeader :title="text('common.settings')" /></template>
    <template #models>
      <BaseTabs v-model="modelsTab" :tabs="MODELS_TABS" :label="text('settings.view.modelsTabsLabel')" @show="handleTabShow">
        <template #providers><ModelProvidersView @open-accounts="openAccounts" /></template>
        <template #local-models><LocalModelsView /></template>
      </BaseTabs>
    </template>
    <template #agent>
      <BaseTabs v-model="agentTab" :tabs="AGENT_TABS" :label="text('settings.view.agentTabsLabel')" @show="handleTabShow">
        <template #agents><LanguageAndAgentsView /></template>
        <template #connectors><ConnectorsView /></template>
        <template #skills><SkillsView /></template>
        <template #memories><MemoriesView /></template>
        <template #history>
          <QuickPromptHistoryView @open="emit('openPrompt', $event)" />
          <SessionHistoryView />
        </template>
      </BaseTabs>
    </template>
    <template #repository><RepositoriesView /></template>
    <template #accounts>
      <BaseTabs v-model="accountsTab" :tabs="ACCOUNTS_TABS" :label="text('settings.view.accountsTabsLabel')" @show="handleTabShow">
        <template #accounts><AccountsView /></template>
        <template #import><ImportView /></template>
      </BaseTabs>
    </template>
    <template #appearance>
      <AppearanceView />
      <CodeViewerThemesView />
    </template>
    <template #notifications><NotificationsView /></template>
    <template #about><AboutView /></template>
  </BaseSectionedLayout>
</template>
