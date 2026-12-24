import type { IslandProps } from '#renderer/app/islands.ts';
import type { Component } from 'vue';
import { h } from './dom.ts';
import type { Panel, ShowOptions } from './panel.ts';
import { mountIsland } from './window-data.ts';

// What the old window tells the screen of a panel. A screen whose data changes without telling devaim reads it as it shows,
// or only while it shows.
export interface IslandPanelState {
  // Whether the user sees the panel.
  readonly isShown: boolean;
  // The last time that the panel was shown, even while it was shown already: a new object each time. Null until then.
  readonly lastShow: ShowOptions | null;
}

// A panel of the old window whose content is a screen moved to Vue (#133, Step 4): the Vue app draws the screen into
// the element of the panel, from when the panel is created until it is disposed.
export function createIslandPanel<Screen extends Component>(
  component: Screen,
  props: (state: IslandPanelState) => IslandProps<Screen>,
): Panel {
  const element = h('div');
  let lastShow: ShowOptions | null = null;
  const island = mountIsland(element, component, props({ isShown: false, lastShow }));
  return {
    element,
    onShow: (options) => {
      lastShow = { ...options };
      island.update(props({ isShown: true, lastShow }));
    },
    onHide: () => {
      island.update(props({ isShown: false, lastShow }));
    },
    dispose: () => {
      island.unmount();
    },
  };
}
