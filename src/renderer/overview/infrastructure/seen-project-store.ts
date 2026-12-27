import type { SeenProjectStore } from '../application/ports.ts';

const START_KEY = 'seenProjectsSince';

export function createSeenProjectStore(storage: Storage = window.localStorage): SeenProjectStore {
  const buildKey = (projectId: string) => `seenProject:${projectId}`;
  const read = (key: string): number | null => {
    const time = Number(storage.getItem(key) || NaN);
    return Number.isFinite(time) ? time : null;
  };
  const write = (key: string, time: number) => {
    try {
      storage.setItem(key, String(time));
    } catch {
      // The storage is full. What the user saw still counts until devaim quits.
    }
  };
  return {
    read: (projectId) => read(buildKey(projectId)),
    write: (projectId, seenAt) => {
      write(buildKey(projectId), seenAt);
    },
    readStart() {
      const start = read(START_KEY) ?? Date.now();
      write(START_KEY, start);
      return start;
    },
    forgetProject: (projectId) => {
      storage.removeItem(buildKey(projectId));
    },
  };
}
