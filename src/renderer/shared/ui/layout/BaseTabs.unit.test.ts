import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref, shallowRef } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseTabs from './BaseTabs.vue';
import type { TabsHandle, ViewPart } from './layouts.ts';

type TabId = 'agent' | 'review' | 'changes';

const TABS: ViewPart<TabId>[] = [
  { id: 'agent', label: text('common.agent') },
  { id: 'review', label: text('projects.workspace.review') },
  { id: 'changes', label: text('projects.workspace.changes') },
];
const ENGLISH_LABELS: Record<TabId, string> = { agent: 'Agent', review: 'Review', changes: 'Changes' };

describe('BaseTabs', () => {
  it('is a tab list named by its label, with the panel of the selected tab only, in the window language', () => {
    renderTabs('review', 'fr');

    expect({
      list: screen.getByRole('tablist', { name: 'Agent et terminaux' }).textContent,
      selected: screen.getByRole('tab', { selected: true }).textContent,
      panel: screen.getByRole('tabpanel', { name: 'Revue' }).textContent,
      panels: screen.getAllByRole('tabpanel').length,
    }).toEqual({ list: 'AgentRevueModifications', selected: 'Revue', panel: 'Review panel', panels: 1 });
  });

  it('selects the first tab when its model holds an unknown id, as a stored tab that no longer exists', () => {
    renderTabs('gone' as TabId);

    expect({ selected: screen.getByRole('tab', { selected: true }).tabIndex, panel: screen.getByRole('tabpanel').textContent }).toEqual({
      selected: 0,
      panel: 'Agent panel',
    });
  });

  it('selects the tab the user clicks, and shows its panel', async () => {
    const { selected } = renderTabs('agent');

    await userEvent.click(screen.getByRole('tab', { name: 'Changes' }));

    expect({ selected: selected.value, panel: screen.getByRole('tabpanel').textContent }).toEqual({
      selected: 'changes',
      panel: 'Changes panel',
    });
  });

  it('shows the panel of the tab that the screen selects', async () => {
    const { selected } = renderTabs('agent');

    selected.value = 'review';
    await nextTick();

    expect(screen.getByRole('tabpanel', { name: 'Review' }).textContent).toBe('Review panel');
  });

  it.each<{ key: string; from: TabId; to: TabId }>([
    { key: '{ArrowRight}', from: 'agent', to: 'review' },
    { key: '{ArrowRight}', from: 'changes', to: 'agent' },
    { key: '{ArrowLeft}', from: 'agent', to: 'changes' },
    { key: '{Home}', from: 'changes', to: 'agent' },
    { key: '{End}', from: 'agent', to: 'changes' },
  ])('moves from $from to $to on $key, and keeps the focus on the selected tab', async ({ key, from, to }) => {
    const { selected } = renderTabs(from);
    screen.getByRole('tab', { selected: true }).focus();

    await userEvent.keyboard(key);

    expect({ selected: selected.value, focused: document.activeElement?.textContent }).toEqual({
      selected: to,
      focused: ENGLISH_LABELS[to],
    });
  });

  it('reports each tab that the user selects, and whether a key kept the focus on it, but not what the screen selects', async () => {
    const { selected, shows } = renderTabs('agent');

    await userEvent.click(screen.getByRole('tab', { name: 'Review' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Review' }));
    await userEvent.keyboard('{ArrowRight}');
    selected.value = 'agent';
    await nextTick();

    expect(shows.mock.calls).toEqual([
      ['review', { isFocusKept: false }],
      ['review', { isFocusKept: false }],
      ['changes', { isFocusKept: true }],
    ]);
  });

  it('moves the focus with the tab that the screen selects, unless it is elsewhere', async () => {
    const { selected } = renderTabs('review');
    const focused: Array<string | null> = [];
    const select = async (tabId: TabId, from: HTMLElement) => {
      from.focus();
      selected.value = tabId;
      await nextTick();
      focused.push(document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? null);
    };

    await select('changes', screen.getByRole('tab', { name: 'Review' }));
    selected.value = 'review';
    await nextTick();
    await select('agent', screen.getByRole('textbox', { name: 'Comment' }));

    expect(focused).toEqual(['Changes', 'Comment']);
  });

  it('gives the focus to the selected tab when the screen asks for it, but not from what is in its panel', async () => {
    const { handle } = renderTabs('review');
    const focused: Array<string | null | undefined> = [];
    const readFocus = () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent;

    handle()?.takeFocus();
    focused.push(readFocus());
    await userEvent.tab();
    handle()?.takeFocus();
    focused.push(readFocus());

    expect(focused).toEqual(['Review', 'Comment']);
  });

  it('reports nothing when a key stays on the selected tab, and keeps the focus there', async () => {
    const { shows } = renderTabs('changes');
    screen.getByRole('tab', { name: 'Changes' }).focus();

    await userEvent.keyboard('{End}');

    expect({ shows: shows.mock.calls, focused: document.activeElement?.textContent }).toEqual({ shows: [], focused: 'Changes' });
  });

  it('creates every panel at once when it is eager, and shows the one of the selected tab', () => {
    renderTabs('agent', 'en', { isEager: true });

    expect({
      panels: screen.getAllByRole('tabpanel', { hidden: true }).map((panel) => panel.textContent),
      shown: screen.getByRole('tabpanel').textContent,
      controlled: screen.getAllByRole('tab').every((tab) => document.getElementById(tab.getAttribute('aria-controls') ?? '') !== null),
    }).toEqual({ panels: ['Agent panel', 'Review panel', 'Changes panel'], shown: 'Agent panel', controlled: true });
  });

  it('lets the Tab key reach the selected tab only, then the panel', async () => {
    renderTabs('review');

    await userEvent.tab();
    const firstStop = document.activeElement?.textContent;
    await userEvent.tab();

    expect({ firstStop, secondStop: document.activeElement?.getAttribute('aria-label') }).toEqual({
      firstStop: 'Review',
      secondStop: 'Comment',
    });
  });

  it('creates a panel the first time its tab is selected, and keeps it, with its state, while hidden', async () => {
    renderTabs('agent');
    const beforeFirstVisit = screen.queryByRole('textbox', { hidden: true });

    await userEvent.click(screen.getByRole('tab', { name: 'Review' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Comment' }), 'Ship it');
    await userEvent.click(screen.getByRole('tab', { name: 'Agent' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Review' }));

    expect({ beforeFirstVisit, comment: screen.getByRole<HTMLInputElement>('textbox', { name: 'Comment' }).value }).toEqual({
      beforeFirstVisit: null,
      comment: 'Ship it',
    });
  });

  it('points each tab to its own panel once the panel exists', async () => {
    renderTabs('agent');

    await userEvent.click(screen.getByRole('tab', { name: 'Review' }));

    const controlled = screen.getAllByRole('tab').map((tab) => {
      const panelId = tab.getAttribute('aria-controls');
      return panelId === null ? null : document.getElementById(panelId)?.getAttribute('aria-labelledby') === tab.id;
    });
    expect(controlled).toEqual([true, true, null]);
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseTabs, {
      props: { tabs: TABS, label: text('projects.workspace.terminals'), modelValue: 'agent' },
      slots: { agent: () => h('p', 'Agent panel') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});

function renderTabs(initial: TabId, language: Language = 'en', { isEager }: { isEager?: boolean } = {}) {
  const selected = ref<TabId>(initial);
  const shows = vi.fn();
  const handle = shallowRef<TabsHandle | null>(null);
  const Tabs = defineComponent(
    () => () =>
      h(
        BaseTabs<TabId>,
        {
          ref: handle,
          tabs: TABS,
          label: text('projects.workspace.terminals'),
          isEager,
          modelValue: selected.value,
          'onUpdate:modelValue': (value: TabId) => (selected.value = value),
          onShow: shows,
        },
        {
          agent: () => h('p', 'Agent panel'),
          review: () => [h('p', 'Review panel'), h('input', { 'aria-label': 'Comment' })],
          changes: () => h('p', 'Changes panel'),
        },
      ),
  );
  renderComponent(Tabs, {}, { language });
  return { selected, shows, handle: () => handle.value };
}
