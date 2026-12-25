import fs from 'node:fs';
import { readJsonFile, writeJsonFile } from '#main/shared/infrastructure/json-file.ts';
import type { ModelCatalogStore, SavedModelCatalog } from '../application/ports.ts';

interface StoredModelCatalog extends SavedModelCatalog {
  appVersion: string;
}

// Holds the list of one version of devaim, as each version brings its own OpenCode. Without the file, the next start
// only takes longer: a file that devaim cannot read, write or delete is no error for its caller.
export function createModelCatalogStore({ filePath, appVersion }: { filePath: () => string; appVersion: string }): ModelCatalogStore {
  return {
    fetch() {
      const stored = attempt('read', () => readJsonFile<StoredModelCatalog | null>(filePath(), null));
      return stored?.appVersion === appVersion ? { key: stored.key, models: stored.models } : null;
    },
    save(catalog) {
      attempt('save', () => writeJsonFile(filePath(), { appVersion, ...catalog }));
    },
    clear() {
      attempt('delete', () => fs.rmSync(filePath(), { force: true }));
    },
  };
}

function attempt<Result>(action: string, run: () => Result): Result | null {
  try {
    return run();
  } catch (error) {
    console.warn(`Could not ${action} the saved list of models: ${(error as Error).message}`);
    return null;
  }
}
