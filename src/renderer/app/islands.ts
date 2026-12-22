import { type Component, type ComponentInstance, type InjectionKey, type VNodeProps, shallowReactive } from 'vue';

// A screen moved to Vue inside a part of the window that is still the old one (#133, Step 4). The Vue app draws it
// with <Teleport> into the element the old window gives, so the screen gets the gateways, the cache, Pinia, the router,
// the texts and the error handler of the app, as any screen of the app does. The islands go once the shell is in Vue.
export interface Island {
  readonly id: number;
  readonly host: HTMLElement;
  readonly component: Component;
  readonly props: object;
}

type ScreenProps<Screen extends Component> = ComponentInstance<Screen>['$props'];

// The props of a screen, as a parent gives them: those it declares, required or not, and the attributes it passes on,
// such as class. Not the key, the ref or the hooks of a vnode, which would belong to App.vue. A mapped type rather than
// Omit, which keeps only the index signature of a generic component and so would take any props for it.
export type IslandProps<Screen extends Component> = {
  [Key in keyof ScreenProps<Screen> as Key extends keyof VNodeProps ? never : Key]: ScreenProps<Screen>[Key];
};

// How the shell shows a view: a new object each time, so that the view tells a show from the one before it.
export interface ViewShow {
  // Whether the focus goes to the name of the section shown in the navigation, such as after a link from elsewhere.
  readonly isNavigationFocused: boolean;
}

export interface IslandHandle<Screen extends Component> {
  // Gives the screen new props.
  update(props: IslandProps<Screen>): void;
  // Unmounts the screen: its effects stop, and its elements leave the host. Calling it again does nothing.
  unmount(): void;
}

export type MountIsland = <Screen extends Component>(
  host: HTMLElement,
  component: Screen,
  props: IslandProps<Screen>,
) => IslandHandle<Screen>;

export interface Islands {
  // The islands mounted, in the order they were: App.vue draws each into its host.
  readonly list: readonly Island[];
  readonly mount: MountIsland;
}

export const ISLANDS: InjectionKey<Islands> = Symbol('Islands');

export function createIslands(): Islands {
  const list = shallowReactive<Island[]>([]);
  let lastId = 0;
  return {
    list,
    mount(host, component, props) {
      const island = shallowReactive({ id: ++lastId, host, component, props });
      list.push(island);
      return {
        update(nextProps) {
          island.props = nextProps;
        },
        unmount() {
          const index = list.indexOf(island);
          if (index !== -1) list.splice(index, 1);
        },
      };
    },
  };
}
