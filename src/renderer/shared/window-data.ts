import type { IslandHandle, IslandProps, MountIsland } from '#renderer/app/islands.ts';
import type { WindowData } from '#renderer/main.ts';
import type { Component } from 'vue';

// The cache and the gateways of the Vue app, for the screens not moved to Vue yet (#133, Step 4): they read and change
// the data of the main process through them, as the Vue screens will. Removed with the old window in Step 5.
let connectedData: WindowData | null = null;
// How the old window mounts a screen moved to Vue: the Vue app draws it into an element of the old window.
let connectedMount: MountIsland | null = null;

export function connectWindowData(data: WindowData): void {
  connectedData = data;
}

export function windowData(): WindowData {
  if (!connectedData) throw new Error('The window data is not connected yet: index.ts connects it before the shell starts.');
  return connectedData;
}

export function connectIslands(mount: MountIsland): void {
  connectedMount = mount;
}

export function mountIsland<Screen extends Component>(
  host: HTMLElement,
  component: Screen,
  props: IslandProps<Screen>,
): IslandHandle<Screen> {
  if (!connectedMount) throw new Error('The islands are not connected yet: index.ts connects them before the shell starts.');
  return connectedMount(host, component, props);
}
