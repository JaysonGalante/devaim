import type { IslandHandle, IslandProps, ViewShow } from '#renderer/app/islands.ts';
import type { Component } from 'vue';
import { h } from './dom.ts';
import { readStoredValue, storeValue } from './local-preferences.ts';
import type { View } from './sectioned-view.ts';
import { mountIsland } from './window-data.ts';

// What the shell tells a view split into sections: the section it shows, null for the first one, how it last showed the
// view, and where to report the section the user picks.
export interface IslandViewState {
  readonly section: string | null;
  readonly lastShow: ViewShow;
  readonly 'onUpdate:section': (sectionId: string) => void;
}

// A view of the shell moved to Vue (#133, Step 4), split into sections: the Vue app draws it into the element of the
// view, from the first time it shows. It then stays mounted while hidden, with its state. The shell keeps the section
// shown under storageKey, for the next time the view or devaim opens, as createSectionedView() does.
export function createIslandView<Screen extends Component>(
  component: Screen,
  { storageKey, props }: { storageKey: string; props: (state: IslandViewState) => IslandProps<Screen> },
): View {
  const element = h('div', { class: 'island-view', hidden: true });
  let section = readStoredValue(storageKey);
  let lastShow: ViewShow = { isNavigationFocused: false };
  let island: IslandHandle<Screen> | null = null;

  return {
    element,
    show(sectionId, { isNavigationFocused = false } = {}) {
      element.hidden = false;
      lastShow = { isNavigationFocused };
      if (sectionId === undefined) draw();
      else choose(sectionId);
    },
    hide() {
      element.hidden = true;
    },
  };

  function choose(sectionId: string): void {
    section = sectionId;
    storeValue(storageKey, sectionId);
    draw();
  }

  function draw(): void {
    const nextProps = props({ section, lastShow, 'onUpdate:section': choose });
    if (island) island.update(nextProps);
    else island = mountIsland(element, component, nextProps);
  }
}
