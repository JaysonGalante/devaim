import type { UnsavedTextStore } from '../application/ports.ts';
import type { UnsavedText } from '../domain/project-document.ts';

export function createUnsavedTextStore(storage: Storage = window.localStorage): UnsavedTextStore {
  const buildPrefix = (projectId: string) => `unsavedText:${projectId}/`;
  const buildKey = (projectId: string, fileName: string) => `${buildPrefix(projectId)}${fileName}`;
  return {
    read(projectId, fileName) {
      const stored = storage.getItem(buildKey(projectId, fileName));
      return stored === null ? null : (JSON.parse(stored) as UnsavedText);
    },
    write(projectId, fileName, unsaved) {
      try {
        storage.setItem(buildKey(projectId, fileName), JSON.stringify(unsaved));
      } catch {
        // The storage is full. The text is still in the editor, which goes on saving it to its file.
      }
    },
    forget(projectId, fileName) {
      storage.removeItem(buildKey(projectId, fileName));
    },
    forgetProject(projectId) {
      const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? '');
      for (const key of keys) if (key.startsWith(buildPrefix(projectId))) storage.removeItem(key);
    },
  };
}
