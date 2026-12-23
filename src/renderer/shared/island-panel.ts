import type { IslandProps } from '#renderer/app/islands.ts';
import type { Component } from 'vue';
import { h } from './dom.ts';
import type { Panel } from './panel.ts';
import { mountIsland } from './window-data.ts';

// What the old window tells the screen of a panel: whether the user sees it. A screen whose data changes without telling
// devaim reads it as it shows, or only while it shows.
export interface IslandPanelState {
  readonly isShown: boolean;
}

// A panel of the old window whose content is a screen moved to Vue (#133, Step 4): the Vue app draws the screen into
// the element of the panel, from when the panel is created until it is disposed.
export function createIslandPanel<Screen extends Component>(
  component: Screen,
  props: (state: IslandPanelState) => IslandProps<Screen>,
): Panel {
  const element = h('div');
  const island = mountIsland(element, component, props({ isShown: false }));
  return {
    element,
    onShow: () => {
      island.update(props({ isShown: true }));
    },
    onHide: () => {
      island.update(props({ isShown: false }));
    },
    dispose: () => {
      island.unmount();
    },
  };
}
