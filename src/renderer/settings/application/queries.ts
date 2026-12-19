import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import type { AccountsSummary, RepositoryDraft, Settings, SettingsChanges } from '#shared/contract';
import type { SettingsGateway } from './ports.ts';

export interface SettingsData {
  queryClient: QueryClient;
  settings: SettingsGateway;
}

const SETTINGS_KEY = ['settings', 'current'] as const;
const ACCOUNTS_KEY = ['settings', 'accounts'] as const;

// Seeded when the window starts, then kept by settingsUpdated and by the result of each change: never read again.
export function settingsQuery(settings: SettingsGateway) {
  return queryOptions({ queryKey: SETTINGS_KEY, queryFn: () => settings.fetchSettings() });
}

// Read again each time it is asked for.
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
// reads them so for the old sections of Settings, which read them from the cache without watching them.
export async function refreshSettings({ queryClient, settings }: SettingsData): Promise<Settings> {
  return writeSettings(queryClient, await settings.fetchSettings());
}

export async function readAccounts({ queryClient, settings }: SettingsData): Promise<AccountsSummary> {
  const accounts = await settings.fetchAccounts();
  queryClient.setQueryData<AccountsSummary>(ACCOUNTS_KEY, accounts);
  return accounts;
}

export async function updateSettings({ queryClient, settings }: SettingsData, changes: SettingsChanges): Promise<Settings> {
  return writeSettings(queryClient, await settings.updateSettings(changes));
}

export async function addRepository({ queryClient, settings }: SettingsData, draft: RepositoryDraft): Promise<Settings> {
  return writeSettings(queryClient, await settings.addRepository(draft));
}

export async function updateRepository(
  { queryClient, settings }: SettingsData,
  repositoryId: string,
  draft: RepositoryDraft,
): Promise<Settings> {
  return writeSettings(queryClient, await settings.updateRepository(repositoryId, draft));
}

export async function removeRepository({ queryClient, settings }: SettingsData, repositoryId: string): Promise<Settings> {
  return writeSettings(queryClient, await settings.removeRepository(repositoryId));
}

export async function setDefaultRepository({ queryClient, settings }: SettingsData, repositoryId: string): Promise<Settings> {
  return writeSettings(queryClient, await settings.setDefaultRepository(repositoryId));
}

export async function logOutOfClaudeCode({ queryClient, settings }: SettingsData): Promise<AccountsSummary> {
  const accounts = await settings.logOutOfClaudeCode();
  queryClient.setQueryData<AccountsSummary>(ACCOUNTS_KEY, accounts);
  return accounts;
}
