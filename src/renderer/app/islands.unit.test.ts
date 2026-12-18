import { useQueryClient } from '@tanstack/vue-query';
import { userEvent } from '@testing-library/user-event';
import { within } from '@testing-library/vue';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { defineComponent, h, inject, nextTick, onScopeDispose, ref } from 'vue';
import { createMemoryHistory } from 'vue-router';
import { createGateways, createRendererApp, mountRendererApp } from '#renderer/main.ts';
import { SETTINGS_GATEWAY } from '#renderer/settings/index.ts';
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseRadioGroup, BaseStatusMessage, type SelectOption } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import type { AppErrorRecord } from './error-handler.ts';
import type { IslandProps } from './islands.ts';

const unmounts: Array<() => void> = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
  received.length = 0;
});

function mountApp({ language = 'en' as const, onError }: { language?: 'en' | 'fr'; onError?: (record: AppErrorRecord) => void } = {}) {
  const devaim = createFakeDevaim();
  devaim.appLanguage = language;
  const target = document.createElement('div');
  document.body.append(target);
  const instance = mountRendererApp(target, { history: createMemoryHistory(), gateways: createGateways(devaim), onError });
  unmounts.push(() => {
    instance.app.unmount();
    target.remove();
  });
  return instance;
}

function createHost(): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  unmounts.push(() => {
    host.remove();
  });
  return host;
}

// What each probe got from the app: the settings gateway and the cache.
const received: Array<{ settings: unknown; queryClient: unknown }> = [];

// A screen with a button that shows its label and the count of its clicks, then a text in the window language. It
// keeps what the app gave it.
const Probe = defineComponent({
  props: { label: { type: String, required: true } },
  setup(props) {
    const render = useText();
    received.push({ settings: inject(SETTINGS_GATEWAY), queryClient: useQueryClient() });
    const clicks = ref(0);
    return () =>
      h('p', [
        h('button', { type: 'button', onClick: () => clicks.value++ }, `${props.label} ${String(clicks.value)}`),
        ` · ${render(text('common.save'))}`,
      ]);
  },
});

async function clickProbe(host: HTMLElement, times = 1): Promise<void> {
  for (let click = 0; click < times; click++) await userEvent.click(within(host).getByRole('button'));
}

describe('the islands of the old window', () => {
  it('draws a screen into the element the old window gives, with the gateways, the cache and the texts of the app', async () => {
    const { islands, data } = mountApp({ language: 'fr' });
    const host = createHost();

    islands.mount(host, Probe, { label: 'Thème' });
    await nextTick();

    expect({ text: host.textContent, received }).toEqual({
      text: 'Thème 0 · Enregistrer',
      received: [{ settings: data.settings, queryClient: data.queryClient }],
    });
    expect(received[0]?.settings).toBe(data.settings);
    expect(received[0]?.queryClient).toBe(data.queryClient);
  });

  it('draws a screen into an element not in the page yet, as the old window creates a panel before it shows it', async () => {
    const { islands } = mountApp();
    const host = document.createElement('div');

    islands.mount(host, Probe, { label: 'Theme' });
    await nextTick();
    document.body.append(host);
    unmounts.push(() => {
      host.remove();
    });

    expect(host.textContent).toBe('Theme 0 · Save');
  });

  it('draws the islands that the old window mounted before the app was mounted', async () => {
    const { app, islands } = createRendererApp({ history: createMemoryHistory(), gateways: createGateways(createFakeDevaim()) });
    const host = createHost();
    islands.mount(host, Probe, { label: 'Theme' });
    const target = document.createElement('div');
    document.body.append(target);
    unmounts.push(() => {
      app.unmount();
      target.remove();
    });

    app.mount(target);
    await nextTick();

    expect(host.textContent).toBe('Theme 0 · Save');
  });

  it('gives the screen new props, keeping its state', async () => {
    const { islands } = mountApp();
    const host = createHost();
    const island = islands.mount(host, Probe, { label: 'Theme' });
    await nextTick();
    await clickProbe(host);

    island.update({ label: 'Thème' });
    await nextTick();

    expect(host.textContent).toBe('Thème 1 · Save');
  });

  it('unmounts the screen: its effects stop, and its elements leave the host. Unmounting it again does nothing', async () => {
    const { islands } = mountApp();
    const host = createHost();
    const onDispose = vi.fn();
    const Disposing = defineComponent(() => {
      onScopeDispose(onDispose);
      return () => h('p', 'Theme');
    });
    const island = islands.mount(host, Disposing, {});
    await nextTick();
    const textBefore = host.textContent;

    island.unmount();
    island.unmount();
    await nextTick();

    expect({ textBefore, textAfter: host.textContent, disposals: onDispose.mock.calls.length }).toEqual({
      textBefore: 'Theme',
      textAfter: '',
      disposals: 1,
    });
  });

  it('keeps each island apart: unmounting one, even twice, leaves the others and their state', async () => {
    const { islands } = mountApp();
    const [firstHost, middleHost, lastHost] = [createHost(), createHost(), createHost()];
    islands.mount(firstHost, Probe, { label: 'Theme' });
    const middle = islands.mount(middleHost, Probe, { label: 'History' });
    islands.mount(lastHost, Probe, { label: 'Notifications' });
    await nextTick();
    await clickProbe(firstHost);
    await clickProbe(lastHost, 2);

    middle.unmount();
    middle.unmount();
    await nextTick();

    expect([firstHost, middleHost, lastHost].map((host) => host.textContent)).toEqual(['Theme 1 · Save', '', 'Notifications 2 · Save']);
  });

  it('unmounts every island with the app', async () => {
    const { app, islands } = mountApp();
    const host = createHost();
    const onDispose = vi.fn();
    islands.mount(
      host,
      defineComponent(() => {
        onScopeDispose(onDispose);
        return () => h('p', 'Theme');
      }),
      {},
    );
    await nextTick();

    app.unmount();

    expect({ text: host.textContent, disposals: onDispose.mock.calls.length }).toEqual({ text: '', disposals: 1 });
  });

  it('takes the props a screen requires, and none for a screen that takes none', async () => {
    const { islands } = mountApp();
    const host = createHost();

    islands.mount(
      host,
      defineComponent(() => () => h('p', 'Theme')),
      {},
    );
    await nextTick();

    expect(host.textContent).toBe('Theme');
    expectTypeOf<{ label: string }>().toExtend<IslandProps<typeof Probe>>();
    expectTypeOf<{ label?: string }>().not.toExtend<IslandProps<typeof Probe>>();
    expectTypeOf<{ label: number }>().not.toExtend<IslandProps<typeof Probe>>();
  });

  it('takes the props a single-file component declares, and not the key, the ref or the hooks of a vnode', () => {
    expectTypeOf<{ message: null; isSmall: true; class: string }>().toExtend<IslandProps<typeof BaseStatusMessage>>();
    expectTypeOf<{ isSmall: true }>().not.toExtend<IslandProps<typeof BaseStatusMessage>>();
    expectTypeOf<{ message: number }>().not.toExtend<IslandProps<typeof BaseStatusMessage>>();
    expectTypeOf<IslandProps<typeof BaseStatusMessage>>().not.toHaveProperty('key');
    expectTypeOf<IslandProps<typeof BaseStatusMessage>>().not.toHaveProperty('ref');
    expectTypeOf<IslandProps<typeof BaseStatusMessage>>().not.toHaveProperty('onVnodeMounted');
  });

  // The props of a generic component hold an index signature, so it takes an unknown prop next to those it requires.
  it('takes the props a generic single-file component declares, and refuses one it requires left out or of another type', () => {
    type RadioGroupProps = { legend: string; options: readonly SelectOption<string>[]; modelValue: string };

    expectTypeOf<RadioGroupProps>().toExtend<IslandProps<typeof BaseRadioGroup>>();
    expectTypeOf<Omit<RadioGroupProps, 'modelValue'>>().not.toExtend<IslandProps<typeof BaseRadioGroup>>();
    expectTypeOf<Omit<RadioGroupProps, 'modelValue'> & { modelValue: number }>().not.toExtend<IslandProps<typeof BaseRadioGroup>>();
  });

  it('reports an error of an island to the error handler of the app', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reported: AppErrorRecord[] = [];
    const { islands } = mountApp({ onError: (record) => reported.push(record) });
    const failure = new Error('Disk full');

    islands.mount(
      createHost(),
      defineComponent(() => {
        throw failure;
      }),
      {},
    );
    await nextTick();

    expect(reported.map(({ cause }) => cause)).toEqual([failure]);
  });
});
