import { expect, onTestFinished } from 'vitest';
import { type Component, type ComponentInstance, type VNodeProps, defineComponent, h, nextTick, shallowReactive, Teleport } from 'vue';
import { createMemoryHistory } from 'vue-router';
import type { AppErrorRecord } from '#renderer/app/error-handler.ts';
import { type RendererAppInstance, createGateways, mountRendererApp } from '#renderer/main.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { type FakeDevaim, createFakeDevaim } from './fake-devaim.ts';

type AllProps<Screen extends Component> = ComponentInstance<Screen>['$props'];

// The props of a screen, as a parent gives them: those it declares, required or not, and the attributes it passes on,
// such as class. Not the key, the ref or the hooks of a vnode. A mapped type rather than Omit, which keeps only the index
// signature of a generic component and so would take any props for it.
export type ScreenProps<Screen extends Component> = {
  [Key in keyof AllProps<Screen> as Key extends keyof VNodeProps ? never : Key]: AllProps<Screen>[Key];
};

export interface MountedScreen<Screen extends Component> {
  // Gives the screen new props, as its parent does. It draws them on the next tick.
  update(props: ScreenProps<Screen>): void;
  unmount(): void;
}

export interface ScreenApp extends RendererAppInstance {
  readonly devaim: FakeDevaim;
  // Mounts a screen of the app into a host in the page, and waits until it is drawn.
  mountScreen<Screen extends Component>(
    screen: Screen,
    props: ScreenProps<Screen>,
  ): Promise<{ host: HTMLElement; mounted: MountedScreen<Screen> }>;
  // Calls a composable in the setup of a screen, and gives what it returns.
  mountComposable<Result>(composable: () => Result): Promise<Result>;
}

// The Vue app of the window, mounted on the gateways of a fake window.devaim and a real cache, for the tests of a
// screen: seed the cache through app.data, then mount the screen. The app draws the screens that the test mounts, and not
// the shell. It unmounts with them when the test ends, and the test fails if the app caught an error, such as a screen that
// throws while it draws: the app would only log it and draw nothing, which a test of what the screen shows may take for a
// screen that waits.
export function createScreenApp({
  devaim = createFakeDevaim(),
  language = 'en',
}: { devaim?: FakeDevaim; language?: Language } = {}): ScreenApp {
  devaim.appLanguage = language;
  const screens = shallowReactive<Array<{ id: number; host: HTMLElement; component: Component; props: object }>>([]);
  let lastId = 0;
  const target = document.createElement('div');
  document.body.append(target);
  const errors: AppErrorRecord[] = [];
  const instance = mountRendererApp(target, {
    root: defineComponent(
      () => () => screens.map(({ id, host, component, props }) => h(Teleport, { key: id, to: host }, [h(component, props)])),
    ),
    history: createMemoryHistory(),
    gateways: createGateways(devaim),
    onError: (record) => errors.push(record),
  });
  const hosts: HTMLElement[] = [];
  onTestFinished(() => {
    instance.app.unmount();
    for (const element of [target, ...hosts]) element.remove();
    expect(
      errors.map(({ info, cause }) => `${info}: ${String(cause)}`),
      'errors the app caught',
    ).toEqual([]);
  });
  const mountScreen: ScreenApp['mountScreen'] = async (component, props) => {
    const host = document.createElement('div');
    document.body.append(host);
    hosts.push(host);
    const screen = shallowReactive({ id: ++lastId, host, component, props: props as object });
    screens.push(screen);
    await nextTick();
    const mounted = {
      update: (nextProps: object) => {
        screen.props = nextProps;
      },
      unmount: () => {
        const index = screens.indexOf(screen);
        if (index !== -1) screens.splice(index, 1);
      },
    };
    return { host, mounted };
  };
  return {
    ...instance,
    devaim,
    mountScreen,
    async mountComposable(composable) {
      let result: { value: ReturnType<typeof composable> } | undefined;
      await mountScreen(
        defineComponent(() => {
          result = { value: composable() };
          return () => null;
        }),
        {},
      );
      if (!result) throw new Error('The screen did not call the composable.');
      return result.value;
    },
  };
}
