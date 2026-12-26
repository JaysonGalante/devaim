import type { BrowserWindowConstructorOptions } from 'electron';

// The page takes the place of the title bar, and the system draws the window buttons over it, in the colors of
// window-theme.ts. Outside macOS, such a window has no menu bar either, but the shortcuts of the menu still work.
export function buildTitleBarOptions(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  if (platform === 'darwin') return { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 14 } };
  return { titleBarStyle: 'hidden', titleBarOverlay: true };
}
