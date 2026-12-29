import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import { useSetting } from '#renderer/settings/index.ts';
import type { CodeViewerTheme } from '#shared/contract';
import { type ListedTheme, findChoice, findShownTheme, listThemes } from '../domain/themes.ts';
import { CODE_VIEWER_THEME_GATEWAY } from './ports.ts';
import { savedThemesQuery } from './queries.ts';

export interface ChosenTheme {
  readonly themes: Readonly<Ref<readonly ListedTheme[]>>;
  // The id of a theme, or that of Auto.
  readonly choice: Readonly<Ref<string>>;
  // The theme that the choice shows, in the colors that the user saved.
  readonly shown: Readonly<Ref<ListedTheme>>;
  readonly theme: Readonly<Ref<CodeViewerTheme>>;
  // Why the last choice was not saved, until the next one.
  readonly error: Readonly<Ref<Error | null>>;
  readonly choose: (id: string) => void;
}

// The theme that the user chose for the code. A choice applies at once, wherever the window shows code. isDark says whether the window
// is dark, for Auto.
export function useChosenTheme(isDark: () => boolean): ChosenTheme {
  const gateway = inject(CODE_VIEWER_THEME_GATEWAY);
  if (!gateway) throw new Error('The gateway of the themes of the code is not provided: createRendererApp() provides it.');
  // As they are, not as the proxies of Vue: a theme goes back to the main process, and Electron cannot copy a proxy.
  const { data: saved } = useQuery({ ...savedThemesQuery(gateway), shallow: true });
  const { value: id, error, change } = useSetting('codeViewerThemeId');
  const themes = computed(() => listThemes(saved.value ?? []));
  const choice = computed(() => findChoice(themes.value, id.value));
  const shown = computed(() => findShownTheme(themes.value, choice.value, isDark()));
  return { themes, choice, shown, theme: computed(() => shown.value.theme), error, choose: change };
}
