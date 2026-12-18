import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import { markConnectorsStale } from '#renderer/agents/index.ts';
import { markMemoriesStale } from '#renderer/memories/index.ts';
import { type SettingsGateway, markSettingsStale, settingsQuery } from '#renderer/settings/index.ts';
import { isSame, runChange, watchData, write } from '#renderer/shared/cache/index.ts';
import type { ImportItemId, ImportResult, ImportScan, Settings } from '#shared/contract';
import type { MigrationGateway } from './ports.ts';

export interface MigrationData {
  queryClient: QueryClient;
  migration: MigrationGateway;
}

// What connectMigration() watches: the main process reads Claude Code in the repositories of the settings.
export interface MigrationSources {
  queryClient: QueryClient;
  settings: SettingsGateway;
}

const SCAN_KEY = ['migration', 'scan'] as const;
// How importing each item marks stale the data of the window it changes: memories also turn on sharing them with the
// agents, a setting. The instructions, the permissions, the commands, the agents and the skills of a plugin go to the
// OpenCode config, which the window does not read.
const MARKS_BY_ITEM: Partial<Record<ImportItemId, ReadonlyArray<(queryClient: QueryClient) => Promise<void>>>> = {
  memories: [markMemoriesStale, markSettingsStale],
  'mcp-servers': [markConnectorsStale],
  'agent-defaults': [markSettingsStale],
};

// Read again each time it is asked for, as Claude Code changes outside devaim: what it holds that devaim can import.
export function importScanQuery(migration: MigrationGateway) {
  return queryOptions({ queryKey: SCAN_KEY, queryFn: () => migration.scanImport() });
}

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// of the same data is still running, and writes what it reads.
export async function readImportScan({ queryClient, migration }: MigrationData): Promise<ImportScan> {
  return write(queryClient, importScanQuery(migration).queryKey, await migration.scanImport());
}

// Marks the scan stale when the repositories of the settings change, until the returned function is called.
export function connectMigration({ queryClient, settings }: MigrationSources): () => void {
  return watchData(queryClient, settingsQuery(settings).queryKey, (previous, next) =>
    isSame(listRepositoryPaths(previous), listRepositoryPaths(next)) ? [] : [SCAN_KEY],
  );
}

// Importing answers what it imported of each item, or null when the user does not confirm, which leaves the cache as it
// was. The import leaves Claude Code, and so the scan, as they were: it marks stale the data of the window that each
// item changes, and all of it when it fails, as the main process may fail after importing some items.
export async function applyImport({ queryClient, migration }: MigrationData, itemIds: ImportItemId[]): Promise<ImportResult[] | null> {
  // Each mark once: two items that change the settings mark them once, so that a screen reads them once.
  const marks = new Set(itemIds.flatMap((itemId) => MARKS_BY_ITEM[itemId] ?? []));
  const markImported = () => Promise.all([...marks].map((mark) => mark(queryClient)));
  const results = await runChange(() => migration.applyImport(itemIds), markImported);
  if (results) await markImported();
  return results;
}

function listRepositoryPaths({ repoPath, repositories }: Settings): string[] {
  return [repoPath, ...repositories.map(({ path }) => path)];
}
