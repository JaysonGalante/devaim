import type { WindowPreferences } from '../application/ports.ts';

export function createWindowPreferences(storage: Storage = window.localStorage): WindowPreferences {
  return {
    read(key) {
      try {
        return storage.getItem(key);
      } catch {
        // The storage is out of reach. The window opens as it does the first time.
        return null;
      }
    },
    write(key, value) {
      try {
        storage.setItem(key, value);
      } catch {
        // The storage is full. The window works the same until it closes.
      }
    },
  };
}
