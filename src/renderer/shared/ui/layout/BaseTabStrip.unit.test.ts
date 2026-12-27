import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseTabStrip from './BaseTabStrip.vue';

type Tab = 'open' | 'done' | 'later';
const TABS = [
  { id: 'open' as const, label: 'Open', count: 3 },
  { id: 'done' as const, label: 'Done', count: 0 },
  { id: 'later' as const, label: 'Later' },
];

function renderStrip() {
  const selected = ref<Tab>('open');
  const show = vi.fn((tab: Tab) => {
    selected.value = tab;
  });
  const view = renderComponent(
    defineComponent(() => () => h(BaseTabStrip<Tab>, { tabs: TABS, selected: selected.value, label: 'Tasks', onShow: show })),
  );
  return { view, selected, show };
}

const describeTabs = () =>
  screen
    .getAllByRole('tab')
    .map((tab) => `${tab.textContent}${tab.getAttribute('aria-selected') === 'true' ? ' (selected)' : ''} ${String(tab.tabIndex)}`);

describe('BaseTabStrip', () => {
  it('shows each tab with its count, and is one stop of the Tab key', async () => {
    const { view } = renderStrip();

    expect(describeTabs()).toEqual(['Open 3 (selected) 0', 'Done 0 -1', 'Later -1']);
    expect(screen.getByRole('tablist', { name: 'Tasks' })).toBeDefined();
    expect(await listAxeViolations(view.container)).toEqual([]);
  });

  it('reports the tab clicked, and the one that a key selects, which takes the focus', async () => {
    const { show } = renderStrip();

    await userEvent.click(screen.getByRole('tab', { name: 'Done 0' }));
    await userEvent.keyboard('{ArrowRight}');

    expect({ shown: show.mock.calls, focused: document.activeElement?.textContent }).toEqual({
      shown: [
        ['done', { isFocusKept: false }],
        ['later', { isFocusKept: true }],
      ],
      focused: 'Later',
    });
  });

  it('gives the focus to the tab that the screen selects, only while it has it', async () => {
    const { selected } = renderStrip();
    selected.value = 'done';
    await vi.waitFor(() => {
      expect(describeTabs()[1]).toBe('Done 0 (selected) 0');
    });
    const withoutFocus = document.activeElement;
    screen.getByRole('tab', { name: 'Done 0' }).focus();

    selected.value = 'open';

    await vi.waitFor(() => {
      expect(document.activeElement?.textContent).toBe('Open 3');
    });
    expect(withoutFocus).toBe(document.body);
  });
});
