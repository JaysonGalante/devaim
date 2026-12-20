import { LanguageAndAgentsView, SessionHistoryView, readSessionHistoryAgain, setProviderEnabled } from '#renderer/agents/index.ts';
import { MemoriesView, readMemoriesAgain } from '#renderer/memories/index.ts';
import { ImportView, readImportScanAgain } from '#renderer/migration/index.ts';
import { AccountsView, AppearanceView, NotificationsView, readAccountsAgain, updateSettings } from '#renderer/settings/index.ts';
import { buildViewHeader } from '#renderer/shared/dom.ts';
import { createIslandPanel } from '#renderer/shared/island-panel.ts';
import { type View, createSectionedView } from '#renderer/shared/sectioned-view.ts';
import { windowData } from '#renderer/shared/window-data.ts';
import { AboutView, readUpdateStateAgain } from '#renderer/updates/index.ts';
import type { ProjectTypeLabels, Settings } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { createConnectorsSection } from './connectors-section.ts';
import { createLocalModelsSection } from './local-models-section.ts';
import { createProvidersSection } from './providers-section.ts';
import { createRepositorySection } from './repository-section.ts';
import type { SettingsContext } from './settings-context.ts';
import { createSkillsSection } from './skills-section.ts';

export function createSettingsView({
  projectTypes,
  getSettings,
  onSettingsChange,
}: {
  projectTypes: ProjectTypeLabels;
  getSettings(): Settings;
  onSettingsChange(settings: Settings): void;
}): View {
  const context: SettingsContext = {
    getSettings,
    saveSettings: (changes) => updateSettings(windowData(), changes),
    async setProviderEnabled(providerId, isEnabled) {
      const settings = await setProviderEnabled(windowData(), providerId, isEnabled);
      onSettingsChange(settings);
      return settings;
    },
    openSection(sectionId) {
      view.show(sectionId);
      view.element.querySelector<HTMLElement>('.settings-nav-item.is-selected')?.focus();
    },
  };
  const view = createSectionedView({
    header: buildViewHeader({ title: text('common.settings') }),
    navLabel: text('settings.view.navLabel'),
    storageKey: 'settingsSection',
    sections: [
      {
        id: 'accounts',
        label: text('settings.accounts.title'),
        create: () => createIslandPanel(AccountsView, {}, { onShow: readAccountsWhenShown }),
      },
      { id: 'providers', label: text('settings.providers.title'), create: () => createProvidersSection(context) },
      { id: 'local-models', label: text('settings.localModels.title'), create: () => createLocalModelsSection(context) },
      { id: 'connectors', label: text('common.connectors'), create: createConnectorsSection },
      {
        id: 'memories',
        label: text('settings.memories.title'),
        create: () => createIslandPanel(MemoriesView, {}, { onShow: readMemoriesWhenShown }),
      },
      {
        id: 'history',
        label: text('settings.history.title'),
        create: () => createIslandPanel(SessionHistoryView, {}, { onShow: readSessionsWhenShown }),
      },
      { id: 'skills', label: text('settings.skills.title'), create: () => createSkillsSection({ projectTypes }) },
      { id: 'notifications', label: text('common.notifications'), create: () => createIslandPanel(NotificationsView, {}) },
      { id: 'agents', label: text('settings.agents.title'), create: () => createIslandPanel(LanguageAndAgentsView, {}) },
      { id: 'appearance', label: text('settings.appearance.title'), create: () => createIslandPanel(AppearanceView, {}) },
      { id: 'repository', label: text('settings.repositories.title'), create: () => createRepositorySection(context) },
      {
        id: 'import',
        label: text('settings.import.title'),
        create: () => createIslandPanel(ImportView, {}, { onShow: scanClaudeCodeWhenShown }),
      },
      {
        id: 'about',
        label: text('settings.about.title'),
        create: () => createIslandPanel(AboutView, {}, { onShow: readUpdatesWhenShown }),
      },
    ],
  });
  return view;
}

// Accounts reads the accounts again each time it is shown, as the old section did: the tools and the services they are
// for change outside devaim. On the first show, the island reads them as it mounts, as History does.
function readAccountsWhenShown(): void {
  const { queryClient } = windowData();
  void readAccountsAgain(queryClient);
}

// Memories reads the memories again each time it is shown, as the old section did: the agents write them outside
// devaim. On the first show, the island reads them as it mounts, as History does.
function readMemoriesWhenShown(): void {
  const { queryClient } = windowData();
  void readMemoriesAgain(queryClient);
}

// The History reads the sessions again each time it is shown, as the old section did. On the first show, the island
// draws on the next tick: this marks a key no screen reads yet, and the History reads it once as it mounts.
function readSessionsWhenShown(): void {
  const { queryClient } = windowData();
  void readSessionHistoryAgain(queryClient);
}

// The Import scans Claude Code again each time it is shown, as the old section did, the first show as History does.
function scanClaudeCodeWhenShown(): void {
  const { queryClient } = windowData();
  void readImportScanAgain(queryClient);
}

// About reads the state of the updates again each time it is shown, so that "Checked 2 hours ago" counts from the show.
// On the first show, the island reads it as it mounts, as History does.
function readUpdatesWhenShown(): void {
  const { queryClient } = windowData();
  void readUpdateStateAgain(queryClient);
}
