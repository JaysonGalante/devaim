import { defineStore } from 'pinia';
import { inject, shallowRef } from 'vue';
import { WINDOW_PREFERENCES } from '#renderer/desktop/index.ts';

const PREFERENCE_KEY = 'workspaceSplit';

// The share of the documents beside the terminals, one for every project, which this computer remembers. It is NaN until
// the user moves the divider.
export const useWorkspaceSplit = defineStore('workspaceSplit', () => {
  const preferences = inject(WINDOW_PREFERENCES);
  if (!preferences) throw new Error('The window preferences are not provided: createRendererApp() provides them.');
  return {
    ratio: shallowRef(Number.parseFloat(preferences.read(PREFERENCE_KEY) ?? '')),
    keep: (ratio: number) => {
      preferences.write(PREFERENCE_KEY, String(ratio));
    },
  };
});
