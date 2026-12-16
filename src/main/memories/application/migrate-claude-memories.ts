import type { SettingsStore } from '#main/settings/application/ports.ts';
import { type ImportedMemoryFile, type MemoryFileStore, importMemoriesIntoStore } from './manage-memories.ts';

interface LegacyMemoryMigrationDependencies {
  settings: Pick<SettingsStore, 'fetch' | 'hasMigratedClaudeMemories' | 'markClaudeMemoriesMigrated'>;
  memoryFiles: MemoryFileStore;
  importSource: { readMemories(repoPaths: string[]): ImportedMemoryFile[] };
}

export function migrateLegacyClaudeMemories({ settings, memoryFiles, importSource }: LegacyMemoryMigrationDependencies): {
  importedCount: number;
  skippedCount: number;
} {
  if (settings.hasMigratedClaudeMemories()) return { importedCount: 0, skippedCount: 0 };
  const current = settings.fetch();
  let outcome = { importedCount: 0, skippedCount: 0 };
  if (current.shareMemoriesWithAgents) {
    const repoPaths = [
      current.repoPath,
      ...current.repositories.map((repository) => repository.path).filter((candidate) => candidate !== current.repoPath),
    ].filter(Boolean);
    try {
      const memories = importSource.readMemories(repoPaths);
      if (memories.length > 0) outcome = importMemoriesIntoStore(memoryFiles, memories);
    } catch (error) {
      console.warn(`Could not migrate legacy Claude Code memories: ${(error as Error).message}`);
      return outcome;
    }
  }
  settings.markClaudeMemoriesMigrated();
  return outcome;
}
