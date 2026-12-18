import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import type { Settings, Theme } from '#shared/contract';
import { SETTINGS_GATEWAY } from './ports.ts';
import { settingsQuery, updateSettings } from './queries.ts';

export interface ThemeChoice {
  // The theme the settings hold, or the one the user chose while it is saved. Undefined until the settings are read.
  readonly theme: Readonly<Ref<Theme | undefined>>;
  // Why the last choice was not saved, until the user chooses again.
  readonly error: Readonly<Ref<Error | null>>;
  readonly choose: (theme: Theme) => void;
}

// The theme of the app, and the choice of another one. A choice that fails leaves the theme the settings hold. Only the
// last choice counts: an earlier one that fails while it is saved shows no error and does not move the theme.
export function useTheme(): ThemeChoice {
  const settings = inject(SETTINGS_GATEWAY);
  if (!settings) throw new Error('The settings gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const { data } = useQuery(settingsQuery(settings));
  const { mutate, variables, isPending, error } = useMutation<Settings, Error, Theme>({
    mutationFn: (theme) => updateSettings({ queryClient, settings }, { theme }),
  });

  return {
    // The theme goes to the choice while it is saved, then back to the settings: a radio bound to it is checked again
    // only when the value changes, so this is also what puts the radio back on the saved theme when the save fails.
    theme: computed(() => (isPending.value ? variables.value : data.value?.theme)),
    error,
    choose: (theme) => {
      mutate(theme);
    },
  };
}
