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
    trelloApiKey: '',
    confluenceSiteUrl: '',
    confluenceEmail: '',
    agentLanguage: '',
    shareMemoriesWithAgents: false,
    defaultAutoMode: false,
    appLanguage: 'en',
    vertexProjectId: '',
    vertexLocation: '',
    mutedNotificationKinds: [],
    isUpdateCheckAutomatic: true,
    theme: 'system',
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
