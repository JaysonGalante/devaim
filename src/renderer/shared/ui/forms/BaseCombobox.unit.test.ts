import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen, within } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseCombobox from './BaseCombobox.vue';

interface Fruit {
  readonly id: string;
  readonly name: string;
}

const GROUPS = [
  {
    id: 'fruits',
    label: 'Fruits',
    options: [
      { id: 'apple', name: 'Apple' },
      { id: 'cherry', name: 'Cherry' },
    ],
  },
  { id: 'new', label: 'Or something else', options: [{ id: 'new', name: 'Add this fruit' }] },
];

function renderCombobox({
  error = null,
  active = 'apple',
  ...attributes
}: { error?: unknown; active?: string } & Record<string, unknown> = {}) {
  const typed = ref('');
  const activeId = ref(active);
  const choose = vi.fn();
  const failure = ref({ error, announcement: 0 });
  const view = renderComponent(
    defineComponent(
      () => () =>
        h(
          BaseCombobox<Fruit>,
          {
            label: 'Fruit',
            placeholder: 'Type a fruit',
            icon: 'plus',
            groups: GROUPS,
            ...failure.value,
            modelValue: typed.value,
            'onUpdate:modelValue': (value: string) => (typed.value = value),
            activeId: activeId.value,
            'onUpdate:activeId': (value: string) => (activeId.value = value),
            onChoose: choose,
            ...attributes,
          },
          { option: ({ option }: { option: Fruit }) => option.name, notice: () => h('p', 'Two fruits') },
        ),
    ),
  );
  return { view, typed, activeId, choose, failure };
}

const findField = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Fruit' });
const readActive = () => document.getElementById(findField().getAttribute('aria-activedescendant') ?? '')?.textContent;

describe('BaseCombobox', () => {
  it('lists the options under the name of their group, and tells which one is active', async () => {
    const { view } = renderCombobox();

    const list = screen.getByRole('listbox', { name: 'Fruit' });

    expect(findField().getAttribute('aria-controls')).toBe(list.id);
    expect(
      ['Fruits', 'Or something else'].map((name) =>
        within(within(list).getByRole('group', { name }))
          .getAllByRole('option')
          .map((option) => [option.textContent, option.getAttribute('aria-selected')]),
      ),
    ).toEqual([
      [
        ['Apple', 'true'],
        ['Cherry', 'false'],
      ],
      [['Add this fruit', 'false']],
    ]);
    expect(readActive()).toBe('Apple');
    expect(findField().getAttribute('aria-expanded')).toBe('true');
    // The browser puts a list that scrolls in the tab order, where Enter would choose nothing.
    expect(
      within(list)
        .getAllByRole('group')
        .map((group) => group.getAttribute('tabindex')),
    ).toEqual(['-1', '-1']);
    expect(await listAxeViolations(view.container)).toEqual([]);
  });

  it('marks the option chosen before, and keeps a hidden name for the screen readers', async () => {
    const groups = [{ id: 'fruits', label: 'Fruits', isLabelHidden: true, options: GROUPS[0]?.options ?? [] }];
    const { view } = renderCombobox({ groups, currentId: 'cherry' });

    const options = within(screen.getByRole('group', { name: 'Fruits' })).getAllByRole('option');

    expect({
      current: options.map((option) => option.getAttribute('aria-current')),
      isHidden: screen.getByText('Fruits').className === 'visually-hidden',
      violations: await listAxeViolations(view.container),
    }).toEqual({ current: [null, 'true'], isHidden: true, violations: [] });
  });

  it('moves through the options of every group with the arrows, around the ends, with the focus in the field', async () => {
    const { activeId } = renderCombobox();
    findField().focus();
    const seen: string[] = [];

    for (const key of ['{ArrowDown}', '{ArrowDown}', '{ArrowDown}', '{ArrowUp}']) {
      await userEvent.keyboard(key);
      seen.push(activeId.value);
    }

    expect({ seen, active: readActive(), focused: document.activeElement }).toEqual({
      seen: ['cherry', 'new', 'apple', 'new'],
      active: 'Add this fruit',
      focused: findField(),
    });
  });

  it('brings the active option into view, also as it is drawn', async () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
    renderCombobox({ active: 'cherry' });
    findField().focus();

    await userEvent.keyboard('{ArrowDown}');

    expect(scroll.mock.contexts.map((element) => (element as HTMLElement).textContent)).toEqual(['Cherry', 'Add this fruit']);
    vi.restoreAllMocks();
  });

  it.each([{ shiftKey: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }])(
    'leaves the arrows to the field with %j, such as to select its text',
    async (keys) => {
      const { activeId } = renderCombobox();

      await fireEvent.keyDown(findField(), { key: 'ArrowDown', ...keys });

      expect(activeId.value).toBe('apple');
    },
  );

  it('reports the option clicked, and keeps the focus in the field', async () => {
    const { choose } = renderCombobox();
    findField().focus();

    await userEvent.click(screen.getByRole('option', { name: 'Cherry' }));

    expect({ chosen: choose.mock.calls, focused: document.activeElement }).toEqual({ chosen: [['cherry']], focused: findField() });
  });

  it('tells no active option when the one it is given is not in the list', () => {
    renderCombobox({ active: 'gone' });

    expect(findField().getAttribute('aria-activedescendant')).toBeNull();
  });

  it('ties the error to the field, and says the same one again', async () => {
    const { view, failure } = renderCombobox({ error: new Error('ENOENT') });
    const first = screen.getByRole('alert');

    failure.value = { error: new Error('ENOENT'), announcement: 1 };
    await view.rerender({});

    const field = screen.getByRole('combobox', { description: 'ENOENT' });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert')).not.toBe(first);
  });

  it('gives the field what else it is given, and what the user types to the screen', async () => {
    const onKeydown = vi.fn();
    const { typed } = renderCombobox({ onKeydown, autofocus: true });

    await userEvent.type(findField(), 'ch');

    expect({ typed: typed.value, keys: onKeydown.mock.calls.length, isInvalid: findField().getAttribute('aria-invalid') }).toEqual({
      typed: 'ch',
      keys: 2,
      isInvalid: null,
    });
    expect(findField().hasAttribute('autofocus')).toBe(true);
  });
});
