import { type Ref, computed } from 'vue';
import { useSetting } from '#renderer/settings/index.ts';
import type { CodeViewerTheme } from '#shared/contract';
import { findTheme } from '../domain/themes.ts';

export interface ChosenTheme {
  // Null while the code follows the theme of the window.
  readonly theme: Readonly<Ref<CodeViewerTheme | null>>;
  // Why the last choice was not saved, until the next one.
  readonly error: Readonly<Ref<Error | null>>;
  readonly choose: (id: string) => void;
}

// The theme that the user chose for the code. A choice applies at once, wherever the window shows code.
export function useChosenTheme(): ChosenTheme {
  const { value: id, error, change } = useSetting('codeViewerThemeId');
  return { theme: computed(() => findTheme(id.value)), error, choose: change };
}
