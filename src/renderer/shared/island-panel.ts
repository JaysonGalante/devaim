import type { IslandProps } from '#renderer/app/islands.ts';
import type { Component } from 'vue';
import { h } from './dom.ts';
import type { Panel } from './panel.ts';
import { mountIsland } from './window-data.ts';

// A panel of the old window whose content is a screen moved to Vue (#133, Step 4): the Vue app draws the screen into
// the element of the panel, from when the panel is created until it is disposed. onShow runs each time the panel is
// shown, the first time included, such as to read again data that changes without telling devaim.
export function createIslandPanel<Screen extends Component>(
  component: Screen,
  props: IslandProps<Screen>,
  { onShow }: { onShow?: () => void } = {},
): Panel {
  const element = h('div');
  const island = mountIsland(element, component, props);
  return {
    element,
    ...(onShow && { onShow }),
    dispose: () => {
      island.unmount();
    },
  };
}
