import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, onScopeDispose } from 'vue';
import { createMemoryHistory } from 'vue-router';
import { createGateways, mountRendererApp } from '#renderer/main.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { createIslandPanel } from './island-panel.ts';
import { connectIslands } from './window-data.ts';

const Label = defineComponent({
  props: { label: { type: String, required: true } },
  setup: (props) => () => h('h2', props.label),
});

describe('createIslandPanel', () => {
  it('cannot mount an island before index.ts connects the islands of the Vue app', async () => {
    vi.resetModules();
    const { mountIsland } = await import('./window-data.ts');

    expect(() => mountIsland(document.createElement('div'), Label, { label: 'Appearance' })).toThrow('The islands are not connected yet');
  });

  it('gives the old window a panel that holds a screen moved to Vue, until the panel is disposed', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const { app, islands } = mountRendererApp(target, { history: createMemoryHistory(), gateways: createGateways(createFakeDevaim()) });
    connectIslands(islands.mount);
    const onDispose = vi.fn();
    const Disposing = defineComponent({
      props: { label: { type: String, required: true } },
      setup(props) {
        onScopeDispose(onDispose);
        return () => h('h2', props.label);
      },
    });
    try {
      const panel = createIslandPanel(Disposing, { label: 'Appearance' });
      await nextTick();
      const markupBefore = panel.element.outerHTML;

      await panel.dispose?.();
      await nextTick();

      expect({ markupBefore, markupAfter: panel.element.outerHTML, disposals: onDispose.mock.calls.length }).toEqual({
        markupBefore: '<div><h2>Appearance</h2></div>',
        markupAfter: '<div></div>',
        disposals: 1,
      });
    } finally {
      app.unmount();
      target.remove();
    }
  });

  it('runs what the old window asks each time it shows the panel, and nothing when it asks nothing', () => {
    const target = document.createElement('div');
    document.body.append(target);
    const { app, islands } = mountRendererApp(target, { history: createMemoryHistory(), gateways: createGateways(createFakeDevaim()) });
    connectIslands(islands.mount);
    const onShow = vi.fn();
    try {
      const readAgainPanel = createIslandPanel(Label, { label: 'History' }, { onShow });
      const plainPanel = createIslandPanel(Label, { label: 'Appearance' });

      readAgainPanel.onShow?.();
      readAgainPanel.onShow?.();

      expect({ shows: onShow.mock.calls.length, hasPlainPanelOnShow: 'onShow' in plainPanel }).toEqual({
        shows: 2,
        hasPlainPanelOnShow: false,
      });
    } finally {
      app.unmount();
      target.remove();
    }
  });
});
