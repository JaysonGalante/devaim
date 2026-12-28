<script setup lang="ts">
import { type QueryClient, useQueryClient } from '@tanstack/vue-query';
import { computed, onMounted, useTemplateRef, watch } from 'vue';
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
import { AccountsView, AppearanceView, NotificationsView, RepositoriesView, readAccountsAgain } from '#renderer/settings/index.ts';
import { BaseSectionedLayout, BaseViewHeader, type SectionedLayoutHandle, type ViewPart } from '#renderer/shared/ui/index.ts';
import { SkillsView, readCoreSkillsAgain } from '#renderer/skills/index.ts';
import { AboutView, readUpdateStateAgain } from '#renderer/updates/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { ViewShow } from './selection.ts';

// Settings: its navigation, and its sections, each a screen of the context of its data. It is in app/, the layer that
// puts the contexts together: most of these contexts import settings/, which so cannot import their screens.
// The shell holds the section shown, null or unknown for the first one, and hides the view while another one shows.
// lastShow is a new object each time the shell shows it, the section shown before included.
const { section, lastShow } = defineProps<{ section: string | null; lastShow: ViewShow }>();
const emit = defineEmits<{ 'update:section': [sectionId: SectionId] }>();

const SECTIONS = [
  { id: 'accounts', label: text('settings.accounts.title') },
  { id: 'providers', label: text('settings.providers.title') },
  { id: 'local-models', label: text('settings.localModels.title') },
  { id: 'connectors', label: text('common.connectors') },
  { id: 'memories', label: text('settings.memories.title') },
  { id: 'history', label: text('settings.history.title') },
  { id: 'skills', label: text('settings.skills.title') },
  { id: 'notifications', label: text('common.notifications') },
  { id: 'agents', label: text('settings.agents.title') },
  { id: 'appearance', label: text('settings.appearance.title') },
  { id: 'repository', label: text('settings.repositories.title') },
  { id: 'import', label: text('settings.import.title') },
  { id: 'about', label: text('settings.about.title') },
] as const satisfies ReadonlyArray<ViewPart<string>>;
type SectionId = (typeof SECTIONS)[number]['id'];

// What each section reads again each time it shows, as it changes without telling devaim: the tools and the services
// of the accounts, Ollama, the configs of OpenCode and of Claude Code, the memories the agents write, the sessions, and
// the skills of a repository. About reads the state of the updates, so that "Checked 2 hours ago" counts from the show.
// The first time a section shows, this marks data that no screen reads yet, and the section reads it once as it mounts.
const READS_ON_SHOW: Partial<Record<SectionId, (queryClient: QueryClient) => Promise<void>>> = {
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
const selected = computed<SectionId>({
  get: () => SECTIONS.find(({ id }) => id === section)?.id ?? SECTIONS[0].id,
  set: (sectionId) => {
    emit('update:section', sectionId);
  },
});

// The layout reports a section that shows in place of another one. Only the shell tells that the same one shows again.
watch([selected, () => lastShow], ([sectionId], [previousSectionId]) => {
  if (sectionId === previousSectionId) readAgain(sectionId);
});
onMounted(focusNavigationIfAsked);
watch(() => lastShow, focusNavigationIfAsked);

function readAgain(sectionId: SectionId): void {
  void READS_ON_SHOW[sectionId]?.(queryClient);
  // A sign-in made outside devaim changes the models too.
  if (sectionId === 'providers') refreshModels();
}

function focusNavigationIfAsked(): void {
  if (lastShow.takesFocus) layout.value?.focusSection(selected.value);
}

function openAccounts(): void {
  selected.value = 'accounts';
  layout.value?.focusSection('accounts');
}
</script>

<template>
  <BaseSectionedLayout ref="layout" v-model="selected" :sections="SECTIONS" :nav-label="text('settings.view.navLabel')" @show="readAgain">
    <template #header><BaseViewHeader :title="text('common.settings')" /></template>
    <template #accounts><AccountsView /></template>
    <template #providers><ModelProvidersView @open-accounts="openAccounts" /></template>
    <template #local-models><LocalModelsView /></template>
    <template #connectors><ConnectorsView /></template>
    <template #memories><MemoriesView /></template>
    <template #history><SessionHistoryView /></template>
    <template #skills><SkillsView /></template>
    <template #notifications><NotificationsView /></template>
    <template #agents><LanguageAndAgentsView /></template>
    <template #appearance>
      <AppearanceView />
      <CodeViewerThemesView />
    </template>
    <template #repository><RepositoriesView /></template>
    <template #import><ImportView /></template>
    <template #about><AboutView /></template>
  </BaseSectionedLayout>
</template>
