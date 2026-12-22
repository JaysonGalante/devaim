import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import { markConnectorsStale } from '#renderer/agents/index.ts';
import { markMemoriesStale } from '#renderer/memories/index.ts';
import { type SettingsGateway, markSettingsStale, refreshSettings, settingsQuery } from '#renderer/settings/index.ts';
import { isSame, markForNextShow, markStale, runChange, watchData } from '#renderer/shared/cache/index.ts';
import type { ImportItemId, ImportResult, Settings } from '#shared/contract';
import type { MigrationGateway } from './ports.ts';

export interface MigrationData {
  queryClient: QueryClient;
  migration: MigrationGateway;
  settings: SettingsGateway;
}

// What connectMigration() watches: the main process reads Claude Code in the repositories of the settings.
export interface MigrationSources {
  queryClient: QueryClient;
  settings: SettingsGateway;
}

const SCAN_KEY = ['migration', 'scan'] as const;
// How importing each item marks stale the data of the window it changes, apart from the settings. The instructions, the
// permissions, the commands, the agents and the skills of a plugin go to the OpenCode config, which the window does not
// read.
const MARKS_BY_ITEM: Partial<Record<ImportItemId, ReadonlyArray<(queryClient: QueryClient) => Promise<void>>>> = {
  memories: [markMemoriesStale],
  'mcp-servers': [markConnectorsStale],
};
// The items whose import changes the settings: importing memories turns on sharing them with the agents, and the effort
// and the auto mode become the defaults of new projects.
const SETTINGS_ITEMS: ReadonlySet<ImportItemId> = new Set(['memories', 'agent-defaults']);

// Read again each time it is asked for, as Claude Code changes outside devaim: what it holds that devaim can import.
export function importScanQuery(migration: MigrationGateway) {
  return queryOptions({ queryKey: SCAN_KEY, queryFn: () => migration.scanImport() });
}

// Settings → Import scans Claude Code again each time it is shown, and shows the answer or the error: nothing tells
// devaim when Claude Code changes.
export async function readImportScanAgain(queryClient: QueryClient): Promise<void> {
  await markStale(queryClient, [SCAN_KEY]);
}

// Marks the scan stale when the repositories of the settings change, until the returned function is called. The Import
// scans Claude Code when it next shows: mounted while hidden, it scans nothing on this mark.
export function connectMigration({ queryClient, settings }: MigrationSources): () => void {
  return watchData(
    queryClient,
    settingsQuery(settings).queryKey,
    (previous, next) => (isSame(listRepositoryPaths(previous), listRepositoryPaths(next)) ? [] : [SCAN_KEY]),
    markForNextShow,
  );
}

// Importing answers what it imported of each item, or null when the user does not confirm, which leaves the cache as it
// was. The import leaves Claude Code, and so the scan, as they were. Once it ends, it marks stale the data of the window
// that each item changes, and reads again the settings it changes, as the old section did after each import: the old
// window, such as the new-project dialog, reads them from the cache, where a mark reads nothing while no screen watches
// them. When it fails, as the main process may fail after importing some items, it marks all of it stale, the settings
// included, which the old section did not read either (#183).
export async function applyImport(
  { queryClient, migration, settings }: MigrationData,
  itemIds: ImportItemId[],
): Promise<ImportResult[] | null> {
  // Each mark once, so that a screen reads its data once.
  const marks = new Set(itemIds.flatMap((itemId) => MARKS_BY_ITEM[itemId] ?? []));
  const isSettingsChanged = itemIds.some((itemId) => SETTINGS_ITEMS.has(itemId));
  const markImported = () => Promise.all([...marks].map((mark) => mark(queryClient)));
  const results = await runChange(
    () => migration.applyImport(itemIds),
    () => Promise.all([markImported(), isSettingsChanged && markSettingsStale(queryClient)]),
  );
  if (!results) return null;
  // The import ends even when the settings cannot be read again: they are marked stale instead.
  await Promise.all([
    markImported(),
    isSettingsChanged && refreshSettings({ queryClient, settings }).catch(() => markSettingsStale(queryClient)),
  ]);
  return results;
}

function listRepositoryPaths({ repoPath, repositories }: Settings): string[] {
  return [repoPath, ...repositories.map(({ path }) => path)];
}
