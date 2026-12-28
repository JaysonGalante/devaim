import { describe, expect, it, vi } from 'vitest';
import { effectScope, shallowRef } from 'vue';
import type { CodeViewerTheme } from '#shared/contract';
import { DEVAIM_DARK, DEVAIM_LIGHT } from '#shared/code-viewer-themes/devaim-themes.ts';
import { buildCodeColors } from './code-colors.ts';
import { useCodeColors } from './use-code-colors.ts';

// The theme of the window, which the test changes.
function setUpColorScheme(isDarkFirst: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: isDarkFirst,
    addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_event: string, listener: () => void) => listeners.delete(listener),
  };
  vi.spyOn(window, 'matchMedia').mockReturnValue(query as unknown as MediaQueryList);
  const change = (isDark: boolean) => {
    query.matches = isDark;
    for (const listener of listeners) listener();
  };
  return { change, listeners };
}

describe('the colors of the code on screen', () => {
  it('are those of the theme of the window, and follow it until their screen closes', () => {
    const { change, listeners } = setUpColorScheme(true);
    const scope = effectScope();
    const colors = scope.run(() => useCodeColors(() => null));

    const atFirst = colors?.value;
    change(false);
    const onceLight = colors?.value;
    scope.stop();

    expect({ atFirst, onceLight, listeners: listeners.size }).toEqual({
      atFirst: buildCodeColors(DEVAIM_DARK),
      onceLight: buildCodeColors(DEVAIM_LIGHT),
      listeners: 0,
    });
  });

  it('are those of the theme that the user chose, whatever the theme of the window', () => {
    const { change } = setUpColorScheme(true);
    const theme = shallowRef<CodeViewerTheme | null>(DEVAIM_LIGHT);
    const colors = effectScope().run(() => useCodeColors(() => theme.value));

    const chosen = colors?.value;
    change(false);
    const onceLight = colors?.value;
    theme.value = DEVAIM_DARK;

    expect({ chosen, onceLight, onceDark: colors?.value }).toEqual({
      chosen: buildCodeColors(DEVAIM_LIGHT),
      onceLight: buildCodeColors(DEVAIM_LIGHT),
      onceDark: buildCodeColors(DEVAIM_DARK),
    });
  });
});
