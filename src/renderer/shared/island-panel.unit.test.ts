import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, onScopeDispose } from 'vue';
import { createMemoryHistory } from 'vue-router';
import { createGateways, mountRendererApp } from '#renderer/main.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { type IslandPanelState, createIslandPanel } from './island-panel.ts';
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
      const panel = createIslandPanel(Disposing, () => ({ label: 'Appearance' }));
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

  it('tells the screen whether the user sees it, from before it first shows', async () => {
    const target = document.createElement('div');
    document.body.append(target);
    const { app, islands } = mountRendererApp(target, { history: createMemoryHistory(), gateways: createGateways(createFakeDevaim()) });
    connectIslands(islands.mount);
    try {
      const panel = createIslandPanel(Label, ({ isShown }) => ({ label: isShown ? 'shown' : 'hidden' }));
      const readText = async () => {
        await nextTick();
        return panel.element.textContent;
      };

      const texts = [await readText()];
      for (const tell of [panel.onShow, panel.onShow, panel.onHide]) {
        tell?.();
        texts.push(await readText());
      }

      expect(texts).toEqual(['hidden', 'shown', 'shown', 'hidden']);
    } finally {
      app.unmount();
      target.remove();
    }
  });

  it('tells the screen each time that the panel is shown, and whether the focus stays where it is', () => {
    const update = vi.fn();
    connectIslands(() => ({ update, unmount: vi.fn() }));
    const states: IslandPanelState[] = [];
    const panel = createIslandPanel(Label, (state) => {
      states.push(state);
      return { label: 'Reviews' };
    });

    panel.onShow?.();
    panel.onShow?.({ isFocusKept: true });
    panel.onHide?.();

    expect(states).toEqual([
      { isShown: false, lastShow: null },
      { isShown: true, lastShow: {} },
      { isShown: true, lastShow: { isFocusKept: true } },
      { isShown: false, lastShow: { isFocusKept: true } },
    ]);
    expect(states[3]?.lastShow).toBe(states[2]?.lastShow);
    expect(update).toHaveBeenCalledTimes(3);
  });
});
