import { userEvent } from '@testing-library/user-event';
import { within } from '@testing-library/vue';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { type PropType, defineComponent, h, nextTick, ref } from 'vue';
import { createMemoryHistory } from 'vue-router';
import type { ViewShow } from '#renderer/app/islands.ts';
import { createGateways, mountRendererApp } from '#renderer/main.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { createIslandView } from './island-view.ts';
import { connectIslands } from './window-data.ts';

const STORAGE_KEY = 'demoSection';
// What the view got on each draw.
const draws: Array<{ section: string | null; lastShow: ViewShow }> = [];
// Whether the user saw the view on each draw.
const sights: boolean[] = [];

// A view that shows the section the shell gives, and a count of clicks that it keeps. Its other button picks About.
const DemoView = defineComponent({
  props: {
    title: { type: String, required: true },
    isShown: { type: Boolean, required: true },
    section: { type: null as unknown as PropType<string | null>, required: true },
    lastShow: { type: Object as PropType<ViewShow>, required: true },
  },
  emits: { 'update:section': (sectionId: string) => typeof sectionId === 'string' },
  setup(props, { emit }) {
    const clicks = ref(0);
    return () => {
      draws.push({ section: props.section, lastShow: props.lastShow });
      sights.push(props.isShown);
      return h('section', [
        `${props.title}: ${props.section ?? 'first'}`,
        h('button', { type: 'button', onClick: () => clicks.value++ }, `Clicked ${String(clicks.value)}`),
        h('button', { type: 'button', onClick: () => emit('update:section', 'about') }, 'About'),
      ]);
    };
  },
});

beforeEach(() => {
  localStorage.clear();
  draws.length = 0;
  sights.length = 0;
});

afterEach(() => {
  localStorage.clear();
});

// The app that draws the islands, as the window does.
function openWindow() {
  const target = document.createElement('div');
  document.body.append(target);
  const instance = mountRendererApp(target, { history: createMemoryHistory(), gateways: createGateways(createFakeDevaim()) });
  onTestFinished(() => {
    instance.app.unmount();
    target.remove();
  });
  return instance;
}

function createView() {
  const { islands } = openWindow();
  const mount = vi.fn(islands.mount);
  connectIslands(mount as typeof islands.mount);
  const view = createIslandView(DemoView, { storageKey: STORAGE_KEY, props: (state) => ({ ...state, title: 'Demo' }) });
  document.body.append(view.element);
  onTestFinished(() => {
    view.element.remove();
  });
  return { view, mount };
}

describe('createIslandView', () => {
  it('is hidden, and draws nothing, until the shell shows it', async () => {
    const { view, mount } = createView();

    await nextTick();

    expect({ isHidden: view.element.hidden, mounts: mount.mock.calls.length, text: view.element.textContent }).toEqual({
      isHidden: true,
      mounts: 0,
      text: '',
    });
  });

  it.each([
    { label: 'no section when none is stored', stored: null, shown: undefined, text: 'Demo: first', kept: null },
    { label: 'the section stored', stored: 'history', shown: undefined, text: 'Demo: history', kept: 'history' },
    { label: 'the section the shell asks for, which it stores', stored: 'history', shown: 'skills', text: 'Demo: skills', kept: 'skills' },
  ])('shows the view in its element, with $label', async ({ stored, shown, text, kept }) => {
    if (stored !== null) localStorage.setItem(STORAGE_KEY, stored);
    const { view } = createView();

    view.show(shown);
    await nextTick();

    expect({
      isHidden: view.element.hidden,
      text: view.element.querySelector('section')?.firstChild?.textContent,
      kept: localStorage.getItem(STORAGE_KEY),
    }).toEqual({ isHidden: false, text, kept });
  });

  it('shows a view that is not split into sections, and stores nothing for it', async () => {
    const { islands } = openWindow();
    connectIslands(islands.mount);
    const view = createIslandView(DemoView, { props: (state) => ({ ...state, title: 'Demo' }) });
    onTestFinished(() => {
      view.element.remove();
    });

    view.show();
    await nextTick();
    view.show('history');
    await nextTick();

    expect({ texts: draws.map(({ section }) => section), stored: localStorage.length }).toEqual({ texts: [null, 'history'], stored: 0 });
  });

  it('gives the view the section the user picked in it, and stores it for the next time devaim opens', async () => {
    const { view } = createView();
    view.show('history');
    await nextTick();

    await userEvent.click(within(view.element).getByRole('button', { name: 'About' }));
    view.hide();
    view.show();
    await nextTick();

    expect({ text: view.element.querySelector('section')?.firstChild?.textContent, kept: localStorage.getItem(STORAGE_KEY) }).toEqual({
      text: 'Demo: about',
      kept: 'about',
    });
  });

  it('keeps the view mounted, with its state, while it is hidden', async () => {
    const { view, mount } = createView();
    view.show();
    await nextTick();
    await userEvent.click(within(view.element).getByRole('button', { name: 'Clicked 0' }));

    view.hide();
    await nextTick();
    const isHidden = view.element.hidden;
    view.show();
    await nextTick();

    expect({ isHidden, mounts: mount.mock.calls.length, count: within(view.element).getAllByRole('button')[0]?.textContent }).toEqual({
      isHidden: true,
      mounts: 1,
      count: 'Clicked 1',
    });
  });

  it('tells the view whether the user sees it, and hides it with its last show', async () => {
    const { view } = createView();

    for (const act of [view.hide, view.show, view.hide, view.show]) {
      act();
      await nextTick();
    }

    expect({ sights, isSameShow: draws[0]?.lastShow === draws[1]?.lastShow }).toEqual({ sights: [true, false, true], isSameShow: true });
  });

  it('leaves the page once closed, with its view, even one that never showed', async () => {
    const [{ view: shown }, { view: neverShown }] = [createView(), createView()];
    shown.show();
    await nextTick();

    shown.close();
    neverShown.close();
    await nextTick();

    expect([shown, neverShown].map(({ element }) => [element.isConnected, element.childElementCount])).toEqual([
      [false, 0],
      [false, 0],
    ]);
  });

  it('gives a new lastShow each time it shows, with the focus asked for this time only, and the same one when the user picks a section', async () => {
    const { view } = createView();
    view.show('history', { isNavigationFocused: true });
    await nextTick();
    view.show('history');
    await nextTick();
    view.show();
    await nextTick();
    await userEvent.click(within(view.element).getByRole('button', { name: 'About' }));
    await nextTick();

    const shows = draws.map(({ lastShow }) => lastShow);

    expect(draws).toEqual([
      { section: 'history', lastShow: { isNavigationFocused: true } },
      { section: 'history', lastShow: { isNavigationFocused: false } },
      { section: 'history', lastShow: { isNavigationFocused: false } },
      { section: 'about', lastShow: { isNavigationFocused: false } },
    ]);
    expect({ isNewOnShow: shows[1] !== shows[2], isSameOnPick: shows[2] === shows[3] }).toEqual({ isNewOnShow: true, isSameOnPick: true });
  });
});
