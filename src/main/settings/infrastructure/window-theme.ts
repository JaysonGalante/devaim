import { type BrowserWindow, nativeTheme } from 'electron';
import type { Theme } from '#shared/contract';
import type { WindowTheme } from '../application/ports.ts';
import { WINDOW_BACKGROUND_COLORS } from './window-background-colors.ts';

export function createWindowTheme(window: BrowserWindow): WindowTheme {
  const updateBackgroundColor = () => {
    if (!window.isDestroyed()) window.setBackgroundColor(computeWindowBackgroundColor());
  };
  nativeTheme.on('updated', updateBackgroundColor);
  return {
    apply(theme) {
      applyThemeSource(theme);
      updateBackgroundColor();
    },
  };
}

export function applyThemeSource(theme: Theme): void {
  nativeTheme.themeSource = theme;
}

export function computeWindowBackgroundColor(): string {
  return nativeTheme.shouldUseDarkColors ? WINDOW_BACKGROUND_COLORS.dark : WINDOW_BACKGROUND_COLORS.light;
}
