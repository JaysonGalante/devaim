import type { WindowData } from '#renderer/main.ts';

// The cache and the gateways of the Vue app, for the screens not moved to Vue yet (#133, Step 4): they read and change
// the data of the main process through them, as the Vue screens will. Removed with the old window in Step 5.
let connectedData: WindowData | null = null;

export function connectWindowData(data: WindowData): void {
  connectedData = data;
}

export function windowData(): WindowData {
  if (!connectedData) throw new Error('The window data is not connected yet: index.ts connects it before the shell starts.');
  return connectedData;
}
