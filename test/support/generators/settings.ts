import type { AccountsSummary, Repository, Settings } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateRepository(overrides: Partial<Repository> = {}): Repository {
  const number = generateNumber();
  return {
    id: `repository-${number}`,
    path: `/repositories/demo-${number}`,
    worktreeDir: `/worktrees/demo-${number}`,
    baseBranch: 'main',
    setupCommand: '',
    ...overrides,
  };
}

export function generateSettings(overrides: Partial<Settings> = {}): Settings {
  const repository = generateRepository();
  return {
    repoPath: repository.path,
    worktreeDir: repository.worktreeDir,
    baseBranch: repository.baseBranch,
    setupCommand: '',
    defaultModel: null,
    defaultVariant: null,
    quickPromptAgent: null,
    quickPromptAutoMode: false,
    trelloApiKey: '',
    confluenceSiteUrl: '',
    confluenceEmail: '',
    agentLanguage: '',
    shareMemoriesWithAgents: false,
    defaultAutoMode: false,
    areAgentStepsShown: true,
    appLanguage: 'en',
    vertexProjectId: '',
    vertexLocation: '',
    mutedNotificationKinds: [],
    isUpdateCheckAutomatic: true,
    theme: 'system',
    codeViewerThemeId: 'auto',
    areFreeModelsEnabled: false,
    repositories: [repository],
    defaultRepositoryId: repository.id,
    savedSecrets: { trelloToken: false, confluenceApiToken: false, figmaToken: false },
    disabledProviderIds: [],
    ...overrides,
  };
}

export function generateAccounts(overrides: Partial<AccountsSummary> = {}): AccountsSummary {
  return {
    claudeCode: { isInstalled: true, isLoggedIn: true, email: 'dev@example.com' },
    github: { isInstalled: true, isLoggedIn: true, login: 'dev' },
    googleCloud: { isInstalled: false, accounts: [] },
    trello: { isConnected: false },
    confluence: { isConfigured: false, site: null, email: null },
    figma: { isConnected: false },
    ...overrides,
  };
}

// A copy of the settings where each field but those kept holds another value: a test of what reads some fields changes
// all the others at once.
export function changeSettingsExcept(settings: Settings, kept: ReadonlyArray<keyof Settings>): Settings {
  const changeValue = (value: unknown): unknown => {
    if (typeof value === 'boolean') return !value;
    if (typeof value === 'string') return `${value}-changed`;
    if (Array.isArray(value)) return [...(value as unknown[]), 'changed'];
    if (value === null) return 'changed';
    return { ...(value as object), changed: true };
  };
  return Object.fromEntries(
    Object.entries(settings).map(([field, value]) => [field, kept.includes(field as keyof Settings) ? value : changeValue(value)]),
  ) as unknown as Settings;
}
