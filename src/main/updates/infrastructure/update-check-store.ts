import { readJsonFile, writeJsonFile } from '#main/shared/infrastructure/json-file.ts';
import type { UpdateCheck } from '#shared/contract';
import type { UpdateCheckStore } from '../application/ports.ts';

interface StoredUpdateCheck {
  seenVersion?: string;
}

export function createUpdateCheckStore({ filePath }: { filePath: () => string }): UpdateCheckStore {
  let lastCheck: UpdateCheck | null = null;
  return {
    fetchLast: () => lastCheck,
    saveLast(check) {
      lastCheck = check;
    },
    fetchSeenVersion: () => readJsonFile<StoredUpdateCheck>(filePath(), {}).seenVersion ?? null,
    saveSeenVersion(version) {
      writeJsonFile(filePath(), { seenVersion: version });
    },
  };
}
