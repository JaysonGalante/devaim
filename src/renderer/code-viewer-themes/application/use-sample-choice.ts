import { type Ref, computed, inject, shallowRef } from 'vue';
import { WINDOW_PREFERENCES } from '#renderer/desktop/index.ts';
import { type CodeSample, findSample } from '../domain/samples.ts';

const PREFERENCE_KEY = 'codeThemeSample';

// The code that the themes are previewed on, which this computer remembers.
export function useSampleChoice(): { readonly sample: Readonly<Ref<CodeSample>>; readonly choose: (id: string) => void } {
  const preferences = inject(WINDOW_PREFERENCES);
  if (!preferences) throw new Error('The window preferences are not provided: createRendererApp() provides them.');
  const id = shallowRef(preferences.read(PREFERENCE_KEY));
  return {
    sample: computed(() => findSample(id.value)),
    choose: (chosen) => {
      id.value = chosen;
      preferences.write(PREFERENCE_KEY, chosen);
    },
  };
}
