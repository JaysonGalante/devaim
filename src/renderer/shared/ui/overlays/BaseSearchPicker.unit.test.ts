import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen, within } from '@testing-library/vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, defineComponent, h, nextTick, ref } from 'vue';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseSearchPicker from './BaseSearchPicker.vue';
import type { PopoverHandle } from './overlays.ts';

type Tab = 'fruits' | 'vegetables';
interface Food {
  readonly id: string;
}
const FOOD: Record<Tab, readonly string[]> = { fruits: ['apple', 'banana', 'cherry'], vegetables: ['carrot', 'leek'] };

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function renderPicker({ hasTabs = true, hasFooter = true, isMarked = false, chosenId = 'banana' } = {}) {
  const typed = ref('');
  const tab = ref<Tab>('fruits');
  const reports: string[] = [];
  const picker = ref<PopoverHandle>();
  const groups = computed(() => {
    const options = FOOD[tab.value].filter((id) => id.includes(typed.value)).map((id) => ({ id }));
    return options.length > 0 ? [{ id: tab.value, label: tab.value, isLabelHidden: true, options }] : [];
  });
  const view = renderComponent(
    defineComponent(
      () => () =>
        h(
          BaseSearchPicker<Food, Tab>,
          {
            ref: picker as never,
            label: 'Food',
            buttonLabel: `Food, ${chosenId}`,
            isMarked,
            placeholder: 'Search a food',
            tabs: hasTabs
              ? [
                  { id: 'fruits', label: 'Fruits', count: 3 },
                  { id: 'vegetables', label: 'Vegetables', count: 2 },
                ]
              : [],
            tabsLabel: 'Kinds of food',
            groups: groups.value,
            chosenId,
            emptyMessage: 'Nothing matches.',
            modelValue: typed.value,
            'onUpdate:modelValue': (value: string) => (typed.value = value),
            tab: tab.value,
            'onUpdate:tab': (value: Tab) => (tab.value = value),
            onChoose: (id: string) => reports.push(`choose ${id}, focus on ${document.activeElement?.tagName ?? ''}`),
            onOpened: () => reports.push('opened'),
            onClosed: () => reports.push('closed'),
          },
          {
            value: () => chosenId,
            option: ({ option }: { option: Food }) => option.id,
            ...(hasFooter ? { footer: () => h('button', { type: 'button' }, 'Ask') } : {}),
          },
        ),
    ),
  );
  return { view, typed, tab, reports, close: () => picker.value?.close() };
}

const findButton = () => screen.getByRole('button', { name: /^Food/ });
const findField = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Food' });
const findActive = () => document.getElementById(findField().getAttribute('aria-activedescendant') ?? '')?.textContent ?? null;
const isOpen = () => screen.queryByRole('dialog') !== null;

describe('BaseSearchPicker', () => {
  it('shows the one chosen on a button, and opens a panel with the focus in its field, on the one chosen', async () => {
    const { reports } = renderPicker();
    const closed = { text: findButton().textContent.trim(), expanded: findButton().getAttribute('aria-expanded'), isOpen: isOpen() };

    await userEvent.click(findButton());

    expect(closed).toEqual({ text: 'banana', expanded: 'false', isOpen: false });
    expect({
      expanded: findButton().getAttribute('aria-expanded'),
      popup: findButton().getAttribute('aria-haspopup'),
      focused: document.activeElement === findField(),
      placeholder: findField().placeholder,
      tabs: screen.getAllByRole('tab').map((tab) => tab.textContent),
      options: screen.getAllByRole('option').map((option) => [option.textContent, option.getAttribute('aria-current')]),
      active: findActive(),
      footer: within(screen.getByRole('dialog', { name: 'Food' })).getByRole('button', { name: 'Ask' }).textContent,
      reports,
    }).toEqual({
      expanded: 'true',
      popup: 'dialog',
      focused: true,
      placeholder: 'Search a food',
      tabs: ['Fruits 3', 'Vegetables 2'],
      options: [
        ['apple', null],
        ['banana', 'true'],
        ['cherry', null],
      ],
      active: 'banana',
      footer: 'Ask',
      reports: ['opened'],
    });
  });

  it('opens with the down arrow too', async () => {
    renderPicker();
    findButton().focus();

    await userEvent.keyboard('{ArrowDown}');

    expect({ isOpen: isOpen(), active: findActive() }).toEqual({ isOpen: true, active: 'banana' });
  });

  it('chooses with the arrows and Enter, then closes with the focus on its button', async () => {
    const { reports } = renderPicker();
    await userEvent.click(findButton());

    await userEvent.keyboard('{ArrowDown}{Enter}');

    expect({ reports, isOpen: isOpen(), focused: document.activeElement }).toEqual({
      reports: ['opened', 'closed', 'choose cherry, focus on BUTTON'],
      isOpen: false,
      focused: findButton(),
    });
  });

  it('chooses the option clicked', async () => {
    const { reports } = renderPicker();
    await userEvent.click(findButton());

    await userEvent.click(screen.getByRole('option', { name: 'apple' }));

    expect(reports).toEqual(['opened', 'closed', 'choose apple, focus on BUTTON']);
  });

  it('starts from the first one that matches what the user types, and forgets where the arrows led', async () => {
    renderPicker({ chosenId: 'banana' });
    await userEvent.click(findButton());
    await userEvent.keyboard('{ArrowDown}');
    const moved = findActive();

    await userEvent.keyboard('a');
    const typed = findActive();
    await userEvent.keyboard('{Backspace}');

    expect({ moved, typed, cleared: findActive() }).toEqual({ moved: 'cherry', typed: 'apple', cleared: 'banana' });
  });

  it('goes to the other tab, where it starts from the first option', async () => {
    const { tab } = renderPicker();
    await userEvent.click(findButton());

    await userEvent.click(screen.getByRole('tab', { name: 'Vegetables 2' }));

    expect({ tab: tab.value, active: findActive(), options: screen.getAllByRole('option').length }).toEqual({
      tab: 'vegetables',
      active: 'carrot',
      options: 2,
    });
  });

  it('says that nothing matches, and Enter then chooses nothing', async () => {
    const { reports } = renderPicker();
    await userEvent.click(findButton());

    await userEvent.keyboard('zzz{Enter}');

    expect({ message: screen.getByRole('status').textContent, active: findActive(), isOpen: isOpen(), reports }).toEqual({
      message: 'Nothing matches.',
      active: null,
      isOpen: true,
      reports: ['opened'],
    });
  });

  it('shows no tab when there are fewer than two, and no footer without one', async () => {
    renderPicker({ hasTabs: false, hasFooter: false });

    await userEvent.click(findButton());

    const footer = screen.getByRole('dialog').querySelector('.search-picker-footer');
    expect({ tabs: screen.queryByRole('tablist'), footer }).toEqual({ tabs: null, footer: null });
  });

  it.each([
    ['Escape', async () => userEvent.keyboard('{Escape}'), true],
    ['a second click on its button', async () => userEvent.click(findButton()), true],
    ['a pointer pressed outside', async () => fireEvent.pointerDown(document.body), false],
  ])('closes on %s', async (_, close, isFocusBack) => {
    const { reports } = renderPicker();
    await userEvent.click(findButton());

    await close();
    await nextTick();

    expect({ isOpen: isOpen(), isFocusBack: document.activeElement === findButton(), reports }).toEqual({
      isOpen: false,
      isFocusBack,
      reports: ['opened', 'closed'],
    });
  });

  it('closes when the screen asks, and starts again from the one chosen the next time', async () => {
    const { close } = renderPicker();
    await userEvent.click(findButton());
    await userEvent.keyboard('{ArrowDown}');

    close();
    await nextTick();
    const isOpenOnceClosed = isOpen();
    await userEvent.click(findButton());

    expect({ isOpenOnceClosed, active: findActive() }).toEqual({ isOpenOnceClosed: false, active: 'banana' });
  });

  it('is as wide as its button', async () => {
    renderPicker();
    vi.spyOn(findButton(), 'offsetWidth', 'get').mockReturnValue(420);

    await userEvent.click(findButton());

    expect(screen.getByRole('dialog').style.width).toBe('420px');
  });

  it.each([
    { isMarked: true, marks: 1 },
    { isMarked: false, marks: 0 },
  ])('has a mark when it is marked: $isMarked', ({ isMarked, marks }) => {
    renderPicker({ isMarked });

    expect(findButton().querySelectorAll('.search-picker-mark')).toHaveLength(marks);
  });

  it('has no accessibility violations, closed, open or without a match', async () => {
    renderPicker({ isMarked: true });
    const closed = await listAxeViolations(document.body);
    await userEvent.click(findButton());
    const open = await listAxeViolations(document.body);
    await userEvent.keyboard('zzz');

    expect({ closed, open, empty: await listAxeViolations(document.body) }).toEqual({ closed: [], open: [], empty: [] });
  });
});
