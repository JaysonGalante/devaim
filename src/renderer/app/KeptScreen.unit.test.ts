import { describe, expect, it, onTestFinished } from 'vitest';
import { h, nextTick, onUnmounted } from 'vue';
import { renderComponent } from '#test-support/render-component.ts';
import KeptScreen from './KeptScreen.vue';
import type { ScreenShow, Selection } from './selection.ts';

const show = (selection: Selection): ScreenShow => ({ selection, section: null, place: null, takesFocus: false });

// A screen with a field, which writes down each show that it gets.
function drawScreen(current: ScreenShow) {
  const shows: Array<{ isShown: boolean; lastShow: ScreenShow }> = [];
  const ends: string[] = [];
  const Field = {
    setup() {
      onUnmounted(() => ends.push('unmounted'));
      return () => h('input');
    },
  };
  const view = renderComponent(KeptScreen, {
    props: { selection: 'help', current },
    slots: {
      default: (slot: { isShown: boolean; lastShow: ScreenShow }) => {
        shows.push(slot);
        return h(Field);
      },
    },
  });
  onTestFinished(() => {
    view.unmount();
  });
  const go = async (next: ScreenShow) => {
    await view.rerender({ selection: 'help', current: next });
    await nextTick();
  };
  const read = () => {
    const field = view.container.querySelector('input');
    return { value: field?.value ?? null, isHidden: field?.closest('[hidden]') != null };
  };
  return { shows, ends, go, read, field: () => view.container.querySelector('input') };
}

describe('KeptScreen', () => {
  it('draws nothing until the screen shows for the first time', async () => {
    const { shows, go, read } = drawScreen(show('tasks'));
    const before = { shows: shows.length, ...read() };

    await go(show('help'));

    expect({ before, after: read() }).toEqual({
      before: { shows: 0, value: null, isHidden: false },
      after: { value: '', isHidden: false },
    });
  });

  it('hides the screen while another one shows, with what it holds, then shows it again', async () => {
    const { ends, go, read, field } = drawScreen(show('help'));
    const input = field();
    if (input) input.value = 'typed';

    await go(show('project-1'));
    const hidden = read();
    await go(show('help'));

    expect({ hidden, shown: read(), ends }).toEqual({
      hidden: { value: 'typed', isHidden: true },
      shown: { value: 'typed', isHidden: false },
      ends: [],
    });
  });

  it('gives the screen its last show, which stays the same while it is hidden, and a new one each time it shows', async () => {
    const [first, elsewhere, again] = [show('help'), show('tasks'), show('help')];
    const { shows, go } = drawScreen(first);

    await go(elsewhere);
    const hidden = shows.at(-1);
    await go(again);
    const back = shows.at(-1);

    expect(shows[0]).toEqual({ isShown: true, lastShow: first });
    expect({ isShown: hidden?.isShown, isFirst: hidden?.lastShow === first }).toEqual({ isShown: false, isFirst: true });
    expect({ isShown: back?.isShown, isNew: back?.lastShow === again }).toEqual({ isShown: true, isNew: true });
  });
});
