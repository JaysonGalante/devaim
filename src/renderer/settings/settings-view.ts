import { devaim } from '#renderer/shared/api.ts';
import { buildViewHeader } from '#renderer/shared/dom.ts';
import { t } from '#renderer/shared/i18n.ts';
import { type View, createSectionedView } from '#renderer/shared/sectioned-view.ts';
import type { ProjectTypeLabels, Settings } from '#shared/contract';
import { createAboutSection } from './about-section.ts';
import { createAccountsSection } from './accounts-section.ts';
import { createAgentsSection } from './agents-section.ts';
import { createAppearanceSection } from './appearance-section.ts';
import { createConnectorsSection } from './connectors-section.ts';
import { createHistorySection } from './history-section.ts';
import { createImportSection } from './import-section.ts';
import { createLocalModelsSection } from './local-models-section.ts';
import { createMemoriesSection } from './memories-section.ts';
import { createProvidersSection } from './providers-section.ts';
import { createRepositorySection } from './repository-section.ts';
import type { SettingsContext } from './settings-context.ts';
import { createNotificationsSection } from './notifications-section.ts';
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
    async saveSettings(changes) {
      const settings = await devaim.updateSettings(changes);
      onSettingsChange(settings);
      return settings;
    },
    refreshSettings() {
      return context.saveSettings({});
    },
    async setProviderEnabled(providerId, isEnabled) {
      const settings = await devaim.setProviderEnabled(providerId, isEnabled);
      onSettingsChange(settings);
      return settings;
    },
    openSection(sectionId) {
      view.show(sectionId);
      view.element.querySelector<HTMLElement>('.settings-nav-item.is-selected')?.focus();
    },
  };
  const view = createSectionedView({
    header: buildViewHeader({ title: t('common.settings') }),
    navLabel: t('settings.view.navLabel'),
    storageKey: 'settingsSection',
    sections: [
      { id: 'accounts', label: t('settings.accounts.title'), create: () => createAccountsSection(context) },
      { id: 'providers', label: t('settings.providers.title'), create: () => createProvidersSection(context) },
      { id: 'local-models', label: t('settings.localModels.title'), create: () => createLocalModelsSection(context) },
      { id: 'connectors', label: t('common.connectors'), create: createConnectorsSection },
      { id: 'memories', label: t('settings.memories.title'), create: () => createMemoriesSection(context) },
      { id: 'history', label: t('settings.history.title'), create: createHistorySection },
      { id: 'skills', label: t('settings.skills.title'), create: () => createSkillsSection({ projectTypes }) },
      { id: 'notifications', label: t('common.notifications'), create: () => createNotificationsSection(context) },
      { id: 'agents', label: t('settings.agents.title'), create: () => createAgentsSection(context) },
      { id: 'appearance', label: t('settings.appearance.title'), create: () => createAppearanceSection(context) },
      { id: 'repository', label: t('common.repository'), create: () => createRepositorySection(context) },
      { id: 'import', label: t('settings.import.title'), create: () => createImportSection(context) },
      { id: 'about', label: t('settings.about.title'), create: () => createAboutSection(context) },
    ],
  });
  return view;
}
