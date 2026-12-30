import type { ViewedFileStore } from '../application/ports.ts';
import type { ViewedMark } from '../domain/viewed-files.ts';

export function createViewedFileStore(storage: Storage = window.localStorage): ViewedFileStore {
  const buildKey = (projectId: string) => `changesViewed:${projectId}`;
  const forgetProject = (projectId: string) => {
    storage.removeItem(buildKey(projectId));
  };
  return {
    read(projectId) {
      const saved = storage.getItem(buildKey(projectId));
      return saved === null ? new Map() : readMarks(saved);
    },
    write(projectId, marks) {
      if (marks.size === 0) {
        forgetProject(projectId);
        return;
      }
      try {
        storage.setItem(buildKey(projectId), JSON.stringify([...marks]));
      } catch {
        // The storage is full. The marks still hold until the project closes.
      }
    },
    forgetProject,
  };
}

function readMarks(saved: string): ReadonlyMap<string, ViewedMark> {
  // Keep the readable marks if a previous version saved a different entry shape.
  const entries: unknown = JSON.parse(saved);
  if (!Array.isArray(entries)) return new Map();
  return new Map(entries.filter(isViewedEntry));
}

function isViewedEntry(entry: unknown): entry is [string, ViewedMark] {
  if (!Array.isArray(entry) || entry.length !== 2) return false;
  const [key, mark] = entry as unknown[];
  return typeof key === 'string' && typeof mark === 'object' && mark !== null && 'revision' in mark && typeof mark.revision === 'string';
}
