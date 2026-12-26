import type { ChangesViewStore } from '../application/ports.ts';
import { findChangesView } from '../domain/changes-views.ts';

export function createChangesViewStore(storage: Storage = window.localStorage): ChangesViewStore {
  const buildKey = (projectId: string) => `changesView:${projectId}`;
  return {
    read: (projectId) => findChangesView(storage.getItem(buildKey(projectId))),
    write(projectId, view) {
      try {
        storage.setItem(buildKey(projectId), view);
      } catch {
        // The storage is full. The view is still the one chosen until the project closes.
      }
    },
    forgetProject(projectId) {
      storage.removeItem(buildKey(projectId));
    },
  };
}
