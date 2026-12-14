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
    header: buildViewHeader({ title: t('Settings') }),
    navLabel: t('Settings sections'),
    storageKey: 'settingsSection',
    sections: [
      { id: 'accounts', label: t('Accounts'), create: () => createAccountsSection(context) },
      { id: 'providers', label: t('Model providers'), create: () => createProvidersSection(context) },
      { id: 'local-models', label: t('Local models'), create: () => createLocalModelsSection(context) },
      { id: 'connectors', label: t('Connectors'), create: createConnectorsSection },
      { id: 'memories', label: t('Memories'), create: () => createMemoriesSection(context) },
      { id: 'history', label: t('History'), create: createHistorySection },
      { id: 'skills', label: t('Skills'), create: () => createSkillsSection({ projectTypes }) },
      { id: 'notifications', label: t('Notifications'), create: () => createNotificationsSection(context) },
      { id: 'agents', label: t('Language and agents'), create: () => createAgentsSection(context) },
      { id: 'appearance', label: t('Appearance'), create: () => createAppearanceSection(context) },
      { id: 'repository', label: t('Repository'), create: () => createRepositorySection(context) },
      { id: 'import', label: t('Import'), create: () => createImportSection(context) },
      { id: 'about', label: t('About'), create: () => createAboutSection(context) },
    ],
  });
  return view;
}
