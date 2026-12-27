import type { IslandHandle, IslandProps, ViewShow } from '#renderer/app/islands.ts';
import type { Component } from 'vue';
import { h } from './dom.ts';
import { readStoredValue, storeValue } from './local-preferences.ts';
import { mountIsland } from './window-data.ts';

// A view of the shell, such as Help or the scheduled tasks: the shell shows one at a time, on a section when it is split
// into sections.
export interface View {
  element: HTMLElement;
  show(sectionId?: string, options?: Partial<ViewShow>): void;
  hide(): void;
  // Takes the view out of the page, with what it runs.
  close(): void;
}

// What the shell tells a view: whether the user sees it, how it last showed it, and for one split into sections, the
// section it shows, null for the first one, and where to report the section the user picks.
export interface IslandViewState {
  readonly isShown: boolean;
  readonly section: string | null;
  readonly lastShow: ViewShow;
  readonly 'onUpdate:section': (sectionId: string) => void;
}

// A view of the shell moved to Vue (#133, Step 4): the Vue app draws it into the element of the view, from the first
// time it shows. It then stays mounted while hidden, with its state. For a view split into sections, the shell keeps the
// section shown under storageKey, for the next time the view or devaim opens.
export function createIslandView<Screen extends Component>(
  component: Screen,
  { storageKey, props }: { storageKey?: string; props: (state: IslandViewState) => IslandProps<Screen> },
): View {
  const element = h('div', { class: 'island-view', hidden: true });
  let section = storageKey === undefined ? null : readStoredValue(storageKey);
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
      if (island) draw();
    },
    close() {
      island?.unmount();
      element.remove();
    },
  };

  function choose(sectionId: string): void {
    section = sectionId;
    if (storageKey !== undefined) storeValue(storageKey, sectionId);
    draw();
  }

  function draw(): void {
    const nextProps = props({ isShown: !element.hidden, section, lastShow, 'onUpdate:section': choose });
    if (island) island.update(nextProps);
    else island = mountIsland(element, component, nextProps);
  }
}
