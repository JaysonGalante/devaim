import { type BrowserWindow, type TitleBarOverlayOptions, nativeTheme } from 'electron';
import type { Theme } from '#shared/contract';
import type { WindowTheme } from '../application/ports.ts';
import { WINDOW_BACKGROUND_COLORS, WINDOW_BUTTON_SYMBOL_COLORS } from './window-colors.ts';

export function createWindowTheme(window: BrowserWindow, platform: NodeJS.Platform): WindowTheme {
  const updateColors = () => {
    if (window.isDestroyed()) return;
    window.setBackgroundColor(computeWindowBackgroundColor());
    if (platform !== 'darwin') window.setTitleBarOverlay(computeWindowButtonColors());
  };
  updateColors();
  nativeTheme.on('updated', updateColors);
  return {
    apply(theme) {
      applyThemeSource(theme);
      updateColors();
    },
  };
}

export function applyThemeSource(theme: Theme): void {
  nativeTheme.themeSource = theme;
}

export function computeWindowBackgroundColor(): string {
  return WINDOW_BACKGROUND_COLORS[readColorScheme()];
}

// The background is transparent, as the buttons can be over a header, the sidebar or the backdrop of a dialog. The system
// still reads its color, to draw the symbol of the button under the pointer.
function computeWindowButtonColors(): TitleBarOverlayOptions {
  return { color: `${computeWindowBackgroundColor()}00`, symbolColor: WINDOW_BUTTON_SYMBOL_COLORS[readColorScheme()] };
}

function readColorScheme(): 'dark' | 'light' {
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
}
