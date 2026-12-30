import type { ChangesChoiceStore } from '../application/ports.ts';
import { findChangesView } from '../domain/changes-views.ts';

export function createChangesChoiceStore(storage: Storage = window.localStorage): ChangesChoiceStore {
  const buildViewKey = (projectId: string) => `changesView:${projectId}`;
  const buildBranchKey = (projectId: string) => `changesBranch:${projectId}`;
  const buildLayoutKey = (projectId: string) => `changesFileLayout:${projectId}`;
  const write = (key: string, value: string) => {
    try {
      storage.setItem(key, value);
    } catch {
      // The storage is full. What the user chose still holds until the project closes.
    }
  };
  return {
    readView: (projectId) => findChangesView(storage.getItem(buildViewKey(projectId))),
    writeView: (projectId, view) => {
      write(buildViewKey(projectId), view);
    },
    readBranch: (projectId) => storage.getItem(buildBranchKey(projectId)),
    writeBranch: (projectId, key) => {
      write(buildBranchKey(projectId), key);
    },
    readLayout: (projectId) => (storage.getItem(buildLayoutKey(projectId)) === 'flat' ? 'flat' : 'tree'),
    writeLayout: (projectId, layout) => {
      write(buildLayoutKey(projectId), layout);
    },
    forgetProject(projectId) {
      for (const key of [buildViewKey, buildBranchKey, buildLayoutKey]) storage.removeItem(key(projectId));
    },
  };
}
