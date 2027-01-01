import {
  AUTO_CODE_VIEWER_THEME_ID,
  type EditableSettings,
  type Repository,
  type SecretName,
  type SettingsChanges,
  THEMES,
  type Theme,
} from '#shared/contract';
import { type Language, isLanguage, resolveLanguage } from '#shared/i18n/languages.ts';
import { findRepository, resolveRepositories } from './repositories.ts';

export const SECRET_ENVIRONMENT_VARIABLES: Record<SecretName, string> = {
  trelloToken: 'TRELLO_TOKEN',
  confluenceApiToken: 'CONFLUENCE_API_TOKEN',
  figmaToken: 'FIGMA_TOKEN',
};
export const SECRET_NAMES = Object.keys(SECRET_ENVIRONMENT_VARIABLES) as SecretName[];

const EDITABLE_SETTING_NAMES: Record<keyof EditableSettings, true> = {
  repoPath: true,
  worktreeDir: true,
  baseBranch: true,
  setupCommand: true,
  defaultModel: true,
  defaultVariant: true,
  quickPromptAgent: true,
  quickPromptAutoMode: true,
  trelloApiKey: true,
  confluenceSiteUrl: true,
  confluenceEmail: true,
  agentLanguage: true,
  shareMemoriesWithAgents: true,
  defaultAutoMode: true,
  areAgentStepsShown: true,
  appLanguage: true,
  vertexProjectId: true,
  vertexLocation: true,
  mutedNotificationKinds: true,
  isUpdateCheckAutomatic: true,
  theme: true,
  codeViewerThemeId: true,
  areFreeModelsEnabled: true,
};

export const DEFAULT_VERTEX_LOCATION = 'global';

export interface StoredSettings extends Partial<EditableSettings> {
  repositories?: Repository[];
  defaultRepositoryId?: string;
  secrets?: Partial<Record<SecretName, string>>;
  providerKeys?: Record<string, string>;
  disabledProviderIds?: string[];
  hasMigratedClaudeMemories?: boolean;
}

export interface SettingsEnvironment {
  homedir: string;
  locale: string;
  variables: NodeJS.ProcessEnv;
}

export function buildEditableSettings(stored: StoredSettings, environment: SettingsEnvironment): EditableSettings {
  const { repositories, defaultRepositoryId } = resolveRepositories(stored, environment.homedir);
  const defaultRepository = findRepository({ repositories, defaultRepositoryId });
  return {
    repoPath: defaultRepository.path,
    worktreeDir: defaultRepository.worktreeDir,
    baseBranch: defaultRepository.baseBranch,
    setupCommand: defaultRepository.setupCommand,
    defaultModel: stored.defaultModel ?? null,
    defaultVariant: stored.defaultVariant ?? null,
    quickPromptAgent: stored.quickPromptAgent ?? null,
    quickPromptAutoMode: stored.quickPromptAutoMode ?? false,
    trelloApiKey: stored.trelloApiKey ?? environment.variables.TRELLO_API_KEY ?? '',
    confluenceSiteUrl: stored.confluenceSiteUrl ?? '',
    confluenceEmail: stored.confluenceEmail ?? '',
    agentLanguage: stored.agentLanguage ?? '',
    shareMemoriesWithAgents: stored.shareMemoriesWithAgents ?? false,
    defaultAutoMode: stored.defaultAutoMode ?? false,
    areAgentStepsShown: stored.areAgentStepsShown ?? true,
    appLanguage: resolveAppLanguage(stored, environment.locale),
    vertexProjectId:
      stored.vertexProjectId ?? environment.variables.GOOGLE_VERTEX_PROJECT ?? environment.variables.GOOGLE_CLOUD_PROJECT ?? '',
    vertexLocation: stored.vertexLocation || environment.variables.GOOGLE_VERTEX_LOCATION || DEFAULT_VERTEX_LOCATION,
    mutedNotificationKinds: stored.mutedNotificationKinds ?? [],
    isUpdateCheckAutomatic: stored.isUpdateCheckAutomatic ?? true,
    theme: resolveTheme(stored),
    codeViewerThemeId: stored.codeViewerThemeId ?? AUTO_CODE_VIEWER_THEME_ID,
    areFreeModelsEnabled: stored.areFreeModelsEnabled ?? false,
  };
}

export function resolveAppLanguage(stored: StoredSettings, locale: string): Language {
  if (isLanguage(stored.appLanguage)) return stored.appLanguage;
  return resolveLanguage(locale);
}

export function resolveTheme(stored: StoredSettings): Theme {
  return THEMES.find((theme) => theme === stored.theme) ?? 'system';
}

export function assertEditableSettings(changes: Omit<SettingsChanges, 'secrets'>): void {
  for (const name of Object.keys(changes)) {
    if (!(name in EDITABLE_SETTING_NAMES)) throw new Error(`The app cannot change the setting ${name}.`);
  }
  if ('areFreeModelsEnabled' in changes && typeof changes.areFreeModelsEnabled !== 'boolean')
    throw new Error('The switch of the OpenCode free models takes true or false.');
}
