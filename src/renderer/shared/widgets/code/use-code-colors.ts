import { type Ref, computed, onScopeDispose, shallowRef } from 'vue';
import { DEVAIM_DARK, DEVAIM_LIGHT } from '#shared/code-viewer-themes/devaim-themes.ts';
import { isDarkScheme, onColorSchemeChanged } from '../color-scheme.ts';
import { type CodeColors, buildCodeColors } from './code-colors.ts';

// The colors to draw the code with, to bind to the style of what holds it. They follow the theme of the window.
export function useCodeColors(): Readonly<Ref<CodeColors>> {
  const isDark = shallowRef(isDarkScheme());
  onScopeDispose(
    onColorSchemeChanged(() => {
      isDark.value = isDarkScheme();
    }),
  );
  return computed(() => buildCodeColors((isDark.value ? DEVAIM_DARK : DEVAIM_LIGHT).palette));
}
