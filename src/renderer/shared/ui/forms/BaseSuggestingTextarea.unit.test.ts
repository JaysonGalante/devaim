import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref, shallowRef } from 'vue';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseSuggestingTextarea from './BaseSuggestingTextarea.vue';
import type { ComboboxGroup, TextareaHandle } from './fields.ts';

interface Fruit {
  readonly id: string;
}

const FRUITS = [
  { id: 'red', label: 'Red', options: [{ id: 'apple' }, { id: 'cherry' }] },
  { id: 'yellow', label: 'Yellow', options: [{ id: 'banana' }] },
];

async function renderField({
  groups: first = FRUITS,
  isOutdated = false,
}: { groups?: ReadonlyArray<ComboboxGroup<Fruit>>; isOutdated?: boolean } = {}) {
  const [typed, caret, activeId, groups] = [ref(''), ref(0), ref<string | null>(null), shallowRef(first)];
  const [choose, dismiss, keydown] = [vi.fn(), vi.fn(), vi.fn<(event: KeyboardEvent) => void>()];
  const handle = shallowRef<TextareaHandle | null>(null);
  const { container } = renderComponent(
    defineComponent(
      () => () =>
        h(
          BaseSuggestingTextarea<Fruit>,
          {
            ref: handle,
            label: 'Message',
            listLabel: 'Fruits',
            groups: groups.value,
            isOutdated,
            modelValue: typed.value,
            'onUpdate:modelValue': (value: string) => (typed.value = value),
            caret: caret.value,
            'onUpdate:caret': (value: number) => (caret.value = value),
            activeId: activeId.value,
            'onUpdate:activeId': (value: string | null) => (activeId.value = value),
            onChoose: choose,
            onDismiss: dismiss,
            onKeydown: keydown,
          },
          { option: ({ option }: { option: Fruit }) => option.id },
        ),
    ),
  );
  await userEvent.click(findField());
  return { container, typed, caret, groups, choose, dismiss, handle, listKeys: () => keydown.mock.calls.map(([{ key }]) => key) };
}

const findField = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message' });
const readActive = () => document.getElementById(findField().getAttribute('aria-activedescendant') ?? '')?.textContent;

describe('BaseSuggestingTextarea', () => {
  it('lists the options under the name of their group, and says how many there are', async () => {
    const { container } = await renderField();

    const list = screen.getByRole('listbox', { name: 'Fruits' });

    expect({
      controls: findField().getAttribute('aria-controls'),
      red: within(within(list).getByRole('group', { name: 'Red' }))
        .getAllByRole('option')
        .map(({ textContent }) => textContent),
      active: readActive(),
      told: container.querySelector('[aria-live="polite"]')?.textContent,
    }).toEqual({ controls: list.id, red: ['apple', 'cherry'], active: 'apple', told: 'Suggestions: 3. Use the arrows, then Enter.' });
  });

  it('moves through the options with the arrows, around the ends, and takes one with Enter or Tab, or a click', async () => {
    const { choose, typed, listKeys } = await renderField();
    const moves: unknown[] = [];

    for (const key of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown']) {
      await userEvent.keyboard(`{${key}}`);
      moves.push(readActive());
    }
    await userEvent.keyboard('{Enter}{ArrowDown}{Tab}');
    await userEvent.click(screen.getByRole('option', { name: 'banana' }));

    expect({ moves, chosen: choose.mock.calls.flat(), typed: typed.value, keys: listKeys() }).toEqual({
      moves: ['banana', 'cherry', 'banana', 'apple'],
      chosen: ['apple', 'cherry', 'banana'],
      typed: '',
      keys: [],
    });
    expect(document.activeElement).toBe(findField());
  });

  it('reports Escape as a dismissal while the list is open, and every key once it is closed', async () => {
    const { dismiss, groups, listKeys } = await renderField();
    await userEvent.keyboard('{Escape}');
    const whileOpen = { dismissals: dismiss.mock.calls.length, keys: listKeys() };

    groups.value = [];
    await nextTick();
    await userEvent.keyboard('{Escape}{Enter}');

    expect({ whileOpen, dismissals: dismiss.mock.calls.length, keys: listKeys(), list: screen.queryByRole('listbox') }).toEqual({
      whileOpen: { dismissals: 1, keys: [] },
      dismissals: 1,
      keys: ['Escape', 'Enter'],
      list: null,
    });
  });

  it('leaves the keys of a composition and those with a modifier to the text', async () => {
    const { choose, listKeys } = await renderField();

    findField().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}');

    expect({ chosen: choose.mock.calls, keys: listKeys() }).toEqual({ chosen: [], keys: ['Enter', 'Shift', 'Enter'] });
  });

  it('takes no option while others are about to come, and still closes with Escape', async () => {
    const { choose, dismiss, listKeys } = await renderField({ isOutdated: true });

    await userEvent.keyboard('{Enter}{Escape}');

    expect({ chosen: choose.mock.calls, dismissals: dismiss.mock.calls.length, keys: listKeys() }).toEqual({
      chosen: [],
      dismissals: 1,
      keys: ['Enter'],
    });
  });

  it('goes back to the first option once the active one is gone', async () => {
    const { groups } = await renderField();
    await userEvent.keyboard('{ArrowDown}');
    const before = readActive();

    groups.value = [{ id: 'yellow', label: 'Yellow', options: [{ id: 'banana' }] }];
    await nextTick();
    await nextTick();

    expect([before, readActive()]).toEqual(['cherry', 'banana']);
  });

  it('closes the list once the focus leaves the text', async () => {
    await renderField();

    findField().blur();
    await nextTick();

    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('tells where the caret is, and moves it as its screen asks', async () => {
    const { caret, handle } = await renderField({ groups: [] });
    await userEvent.type(findField(), 'one two');
    const afterTyping = caret.value;
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    const afterArrows = caret.value;

    handle.value?.moveCaret(3);
    await nextTick();

    expect({ afterTyping, afterArrows, moved: caret.value, field: findField().selectionStart }).toEqual({
      afterTyping: 7,
      afterArrows: 5,
      moved: 3,
      field: 3,
    });
  });

  it('has no accessibility violations, with its list open', async () => {
    const { container } = await renderField();

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
