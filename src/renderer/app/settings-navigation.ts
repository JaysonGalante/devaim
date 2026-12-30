import type { SectionPart, ViewPart } from '#renderer/shared/ui/index.ts';
import { UnreachableCaseError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';

export const SETTINGS_SECTION_IDS = [
  'providers',
  'local-models',
  'agents',
  'connectors',
  'skills',
  'memories',
  'history',
  'repository',
  'accounts',
  'import',
  'appearance',
  'notifications',
  'about',
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTION_IDS)[number];

export type SettingsGroupId = 'models' | 'agent' | 'repository' | 'accounts' | 'appearance' | 'notifications' | 'about';

export const SETTINGS_GROUPS: readonly SectionPart<SettingsGroupId>[] = [
  {
    id: 'models',
    label: text('settings.view.modelsLabel'),
    description: text('settings.view.modelsDescription'),
    icon: 'cpu',
  },
  {
    id: 'agent',
    label: text('settings.view.agentLabel'),
    description: text('settings.view.agentDescription'),
    icon: 'sparkle',
  },
  {
    id: 'repository',
    label: text('settings.repositories.title'),
    description: text('settings.view.repositoriesDescription'),
    icon: 'folder',
  },
  {
    id: 'accounts',
    label: text('settings.view.accountsLabel'),
    description: text('settings.view.accountsDescription'),
    icon: 'user',
  },
  {
    id: 'appearance',
    label: text('settings.appearance.title'),
    description: text('settings.view.appearanceDescription'),
    icon: 'palette',
  },
  {
    id: 'notifications',
    label: text('common.notifications'),
    description: text('settings.view.notificationsDescription'),
    icon: 'bell',
  },
  {
    id: 'about',
    label: text('settings.about.title'),
    icon: 'info',
    isPinnedBottom: true,
  },
];

export type ModelsTabId = 'providers' | 'local-models';
export const MODELS_TABS: readonly ViewPart<ModelsTabId>[] = [
  { id: 'providers', label: text('settings.providers.title') },
  { id: 'local-models', label: text('settings.localModels.title') },
];

export type AgentTabId = 'agents' | 'connectors' | 'skills' | 'memories' | 'history';
export const AGENT_TABS: readonly ViewPart<AgentTabId>[] = [
  { id: 'agents', label: text('settings.agents.title') },
  { id: 'connectors', label: text('common.connectors') },
  { id: 'skills', label: text('settings.skills.title') },
  { id: 'memories', label: text('settings.memories.title') },
  { id: 'history', label: text('settings.history.title') },
];

export type AccountsTabId = 'accounts' | 'import';
export const ACCOUNTS_TABS: readonly ViewPart<AccountsTabId>[] = [
  { id: 'accounts', label: text('settings.accounts.title') },
  { id: 'import', label: text('settings.import.title') },
];

export function resolveSettingsSection(section: string | null): SettingsSectionId {
  return SETTINGS_SECTION_IDS.find((id) => id === section) ?? SETTINGS_SECTION_IDS[0];
}

export function findSettingsGroup(sectionId: SettingsSectionId): SettingsGroupId {
  switch (sectionId) {
    case 'providers':
    case 'local-models':
      return 'models';
    case 'agents':
    case 'connectors':
    case 'skills':
    case 'memories':
    case 'history':
      return 'agent';
    case 'repository':
      return 'repository';
    case 'accounts':
    case 'import':
      return 'accounts';
    case 'appearance':
      return 'appearance';
    case 'notifications':
      return 'notifications';
    case 'about':
      return 'about';
    default:
      throw new UnreachableCaseError(sectionId);
  }
}

export function defaultSectionForGroup(groupId: SettingsGroupId): SettingsSectionId {
  switch (groupId) {
    case 'models':
      return 'providers';
    case 'agent':
      return 'agents';
    case 'repository':
      return 'repository';
    case 'accounts':
      return 'accounts';
    case 'appearance':
      return 'appearance';
    case 'notifications':
      return 'notifications';
    case 'about':
      return 'about';
    default:
      throw new UnreachableCaseError(groupId);
  }
}

export function createInitialGroupSections(): Record<SettingsGroupId, SettingsSectionId> {
  return {
    models: defaultSectionForGroup('models'),
    agent: defaultSectionForGroup('agent'),
    repository: defaultSectionForGroup('repository'),
    accounts: defaultSectionForGroup('accounts'),
    appearance: defaultSectionForGroup('appearance'),
    notifications: defaultSectionForGroup('notifications'),
    about: defaultSectionForGroup('about'),
  };
}
