import type { RunHeaderStore } from '../application/ports.ts';

const MINIMIZED = 'minimized';

export function createRunHeaderStore(storage: Storage = window.localStorage): RunHeaderStore {
  const buildKey = (projectId: string) => `runHeader:${projectId}`;
  return {
    readIsMinimized: (projectId) => storage.getItem(buildKey(projectId)) === MINIMIZED,
    writeIsMinimized(projectId, isMinimized) {
      if (!isMinimized) {
        storage.removeItem(buildKey(projectId));
        return;
      }
      try {
        storage.setItem(buildKey(projectId), MINIMIZED);
      } catch {
        // The storage is full. What the user chose still holds until the project closes.
      }
    },
    forgetProject(projectId) {
      storage.removeItem(buildKey(projectId));
    },
  };
}
