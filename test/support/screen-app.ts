import { expect, onTestFinished } from 'vitest';
import { type Component, defineComponent, nextTick } from 'vue';
import { createMemoryHistory } from 'vue-router';
import type { AppErrorRecord } from '#renderer/app/error-handler.ts';
import type { IslandHandle, IslandProps } from '#renderer/app/islands.ts';
import { type RendererAppInstance, createGateways, mountRendererApp } from '#renderer/main.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { type FakeDevaim, createFakeDevaim } from './fake-devaim.ts';

export interface ScreenApp extends RendererAppInstance {
  readonly devaim: FakeDevaim;
  // Mounts a screen as the old window shows it, an island of the app, into a host in the page, and waits until it is
  // drawn.
  mountScreen<Screen extends Component>(
    screen: Screen,
    props: IslandProps<Screen>,
  ): Promise<{ host: HTMLElement; island: IslandHandle<Screen> }>;
  // Calls a composable in the setup of a screen mounted as an island, and gives what it returns.
  mountComposable<Result>(composable: () => Result): Promise<Result>;
}

// The Vue app of the window, mounted on the gateways of a fake window.devaim and a real cache, for the tests of a
// screen: seed the cache through app.data, then mount the screen. The app and its screens unmount when the test ends,
// and the test fails if the app caught an error, such as a screen that throws while it draws: the app would only log it
// and draw nothing, which a test of what the screen shows may take for a screen that waits.
export function createScreenApp({
  devaim = createFakeDevaim(),
  language = 'en',
}: { devaim?: FakeDevaim; language?: Language } = {}): ScreenApp {
  devaim.appLanguage = language;
  const target = document.createElement('div');
  document.body.append(target);
  const errors: AppErrorRecord[] = [];
  const instance = mountRendererApp(target, {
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
  const mountScreen: ScreenApp['mountScreen'] = async (screen, props) => {
    const host = document.createElement('div');
    document.body.append(host);
    hosts.push(host);
    const island = instance.islands.mount(host, screen, props);
    await nextTick();
    return { host, island };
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
