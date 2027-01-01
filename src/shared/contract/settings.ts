import type { NotificationKind } from './notifications.ts';
import type { Language } from '../i18n/languages.ts';

export type SecretName = 'trelloToken' | 'confluenceApiToken' | 'figmaToken';

export const THEMES = ['system', 'dark', 'light'] as const;

export type Theme = (typeof THEMES)[number];

export interface EditableSettings {
  repoPath: string;
  worktreeDir: string;
  baseBranch: string;
  setupCommand: string;
  defaultModel: string | null;
  defaultVariant: string | null;
  quickPromptAgent: { model: string | null; variant: string | null } | null;
  quickPromptAutoMode: boolean;
  trelloApiKey: string;
  confluenceSiteUrl: string;
  confluenceEmail: string;
  agentLanguage: string;
  shareMemoriesWithAgents: boolean;
  defaultAutoMode: boolean;
  // Whether an agent keeps the steps of its work, which the Agent tab shows. With some models, they cost requests.
  areAgentStepsShown: boolean;
  appLanguage: Language;
  vertexProjectId: string;
  vertexLocation: string;
  mutedNotificationKinds: NotificationKind[];
  isUpdateCheckAutomatic: boolean;
  theme: Theme;
  // The id of the theme of the code viewer, or AUTO_CODE_VIEWER_THEME_ID.
  codeViewerThemeId: string;
  areFreeModelsEnabled: boolean;
}

export interface Repository {
  id: string;
  path: string;
  worktreeDir: string;
  baseBranch: string;
  setupCommand: string;
}

export interface RepositoryDraft {
  path: string;
  worktreeDir: string;
  baseBranch: string;
  setupCommand: string;
}

export interface Settings extends EditableSettings {
  repositories: Repository[];
  defaultRepositoryId: string;
  savedSecrets: Record<SecretName, boolean>;
  disabledProviderIds: string[];
}

export type SettingsChanges = Partial<EditableSettings> & { secrets?: Partial<Record<SecretName, string>> };
