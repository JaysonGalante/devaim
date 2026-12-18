import { onTestFinished } from 'vitest';
import { type Component, nextTick } from 'vue';
import { createMemoryHistory } from 'vue-router';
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
}

// The Vue app of the window, mounted on the gateways of a fake window.devaim and a real cache, for the tests of a
// screen: seed the cache through app.data, then mount the screen. The app and its screens unmount when the test ends.
export function createScreenApp({
  devaim = createFakeDevaim(),
  language = 'en',
}: { devaim?: FakeDevaim; language?: Language } = {}): ScreenApp {
  devaim.appLanguage = language;
  const target = document.createElement('div');
  document.body.append(target);
  const instance = mountRendererApp(target, { history: createMemoryHistory(), gateways: createGateways(devaim) });
  const hosts: HTMLElement[] = [];
  onTestFinished(() => {
    instance.app.unmount();
    for (const element of [target, ...hosts]) element.remove();
  });
  return {
    ...instance,
    devaim,
    async mountScreen(screen, props) {
      const host = document.createElement('div');
      document.body.append(host);
      hosts.push(host);
      const island = instance.islands.mount(host, screen, props);
      await nextTick();
      return { host, island };
    },
  };
}
