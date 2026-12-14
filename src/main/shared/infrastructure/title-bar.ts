import type { BrowserWindowConstructorOptions } from 'electron';

export function buildTitleBarOptions(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  return platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 14 } } : {};
}
