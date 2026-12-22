import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import { markStale, runChange } from '#renderer/shared/cache/index.ts';
import type { AccountsSummary, RepositoryDraft, Settings, SettingsChanges } from '#shared/contract';
import type { AccountSettingName } from '../domain/accounts.ts';
import type { SettingsGateway } from './ports.ts';

export interface SettingsData {
  queryClient: QueryClient;
  settings: SettingsGateway;
}

const SETTINGS_KEY = ['settings', 'current'] as const;
const ACCOUNTS_KEY = ['settings', 'accounts'] as const;
// The settings the main process reads to describe the accounts, besides the tokens: each of AccountSettingName.
const ACCOUNT_SETTINGS = Object.keys({
  trelloApiKey: true,
  confluenceSiteUrl: true,
  confluenceEmail: true,
} satisfies Record<AccountSettingName, true>) as AccountSettingName[];

// Seeded when the window starts, then kept by settingsUpdated and by the result of each change: never read again.
export function settingsQuery(settings: SettingsGateway) {
  return queryOptions({ queryKey: SETTINGS_KEY, queryFn: () => settings.fetchSettings() });
}

// Read again each time it is asked for, and each time Settings → Accounts shows.
export function accountsQuery(settings: SettingsGateway) {
  return queryOptions({ queryKey: ACCOUNTS_KEY, queryFn: () => settings.fetchAccounts() });
}

// Writes the settings that settingsUpdated carries, until the returned function is called.
export function connectSettings({ queryClient, settings }: SettingsData): () => void {
  queryClient.setQueryDefaults(SETTINGS_KEY, { staleTime: Infinity, gcTime: Infinity });
  return settings.onSettingsUpdated((updated) => writeSettings(queryClient, updated));
}

export function writeSettings(queryClient: QueryClient, settings: Settings): Settings {
  queryClient.setQueryData<Settings>(SETTINGS_KEY, settings);
  return settings;
}

// For a change of another context that failed after the main process may have changed the settings.
export function markSettingsStale(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: SETTINGS_KEY });
}

// Reads the settings and writes them: each call reaches the main process, even while an earlier read is still
// running, so the answer holds what the main process changed before the call. An import that changes the settings
// reads them so for the old window, such as the new-project dialog, which reads them from the cache without watching them.
export async function refreshSettings({ queryClient, settings }: SettingsData): Promise<Settings> {
  return writeSettings(queryClient, await settings.fetchSettings());
}

// Settings → Accounts reads the accounts again each time it is shown, and once a sign-in ends: the tools and the
// services it asks change outside devaim.
export async function readAccountsAgain(queryClient: QueryClient): Promise<void> {
  await markStale(queryClient, [ACCOUNTS_KEY]);
}

// A save that changes what the accounts show, a token or a setting of Trello or Confluence, marks them stale, so that a
// screen showing them reads them again before the save resolves. The main process saves all the changes or none.
export async function updateSettings({ queryClient, settings }: SettingsData, changes: SettingsChanges): Promise<Settings> {
  const previous = queryClient.getQueryData<Settings>(SETTINGS_KEY);
  const updated = writeSettings(queryClient, await settings.updateSettings(changes));
  if (changesAccounts(previous, updated, changes)) await markStale(queryClient, [ACCOUNTS_KEY]);
  return updated;
}

// A token sent is saved, as the main process saves only the tokens that are not empty, and it may replace another.
function changesAccounts(previous: Settings | undefined, updated: Settings, { secrets = {} }: SettingsChanges): boolean {
  return Object.values(secrets).some(Boolean) || ACCOUNT_SETTINGS.some((field) => previous?.[field] !== updated[field]);
}

// The changes of the repositories write the settings they return. One that fails reads the settings again before it
// rethrows, the rule of the Vue screens after a failed change: Settings → Repositories then shows what the settings
// file holds, such as a repository removed outside devaim.
export function addRepository({ queryClient, settings }: SettingsData, draft: RepositoryDraft): Promise<Settings> {
  return changeRepositories(queryClient, () => settings.addRepository(draft));
}

export function updateRepository({ queryClient, settings }: SettingsData, repositoryId: string, draft: RepositoryDraft): Promise<Settings> {
  return changeRepositories(queryClient, () => settings.updateRepository(repositoryId, draft));
}

export function removeRepository({ queryClient, settings }: SettingsData, repositoryId: string): Promise<Settings> {
  return changeRepositories(queryClient, () => settings.removeRepository(repositoryId));
}

export function setDefaultRepository({ queryClient, settings }: SettingsData, repositoryId: string): Promise<Settings> {
  return changeRepositories(queryClient, () => settings.setDefaultRepository(repositoryId));
}

function changeRepositories(queryClient: QueryClient, change: () => Promise<Settings>): Promise<Settings> {
  return runChange(
    async () => writeSettings(queryClient, await change()),
    () => markSettingsStale(queryClient),
  );
}

export async function logOutOfClaudeCode({ queryClient, settings }: SettingsData): Promise<AccountsSummary> {
  const accounts = await settings.logOutOfClaudeCode();
  queryClient.setQueryData<AccountsSummary>(ACCOUNTS_KEY, accounts);
  return accounts;
}
