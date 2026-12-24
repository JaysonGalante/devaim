import type { Text } from '#shared/i18n/text.ts';
import { h } from './dom.ts';
import type { Panel, ShowOptions } from './panel.ts';

export interface Tab {
  id: string;
  label: Text | string;
  create(): Panel;
}

export function createTabGroup(
  tabs: Tab[],
  { initialTabId, label, idPrefix }: { initialTabId?: string; label: Text | string; idPrefix: string },
) {
  const panels = new Map<string, Panel>();
  const buttons = new Map(tabs.map((tab) => [tab.id, buildTabButton(tab)]));
  const body = h('div', { class: 'tab-body' });
  let activeTabId = initialTabId ?? tabs[0]?.id ?? '';
  const element = h(
    'div',
    { class: 'tab-group' },
    h('div', { class: 'tab-strip', role: 'tablist', 'aria-label': label }, [...buttons.values()]),
    body,
  );
  activate(activeTabId);

  return {
    element,
    activate,
    showActive: (options?: ShowOptions) => panels.get(activeTabId)?.onShow?.(options),
    hideActive: () => panels.get(activeTabId)?.onHide?.(),
  };

  function buildTabButton(tab: Tab): HTMLButtonElement {
    return h(
      'button',
      {
        id: `${idPrefix}-tab-${tab.id}`,
        class: 'tab',
        role: 'tab',
        type: 'button',
        onClick: () => activate(tab.id),
        onKeydown: (event: KeyboardEvent) => selectTabFromKey(event, tab.id),
      },
      tab.label,
    );
  }

  function activate(tabId: string, showOptions: ShowOptions = {}): void {
    if (tabId !== activeTabId) panels.get(activeTabId)?.onHide?.();
    activeTabId = tabId;
    const panel = ensurePanel(tabId);
    for (const [id, candidate] of panels) candidate.element.hidden = id !== tabId;
    for (const [id, button] of buttons) {
      button.classList.toggle('is-active', id === tabId);
      button.setAttribute('aria-selected', String(id === tabId));
      button.tabIndex = id === tabId ? 0 : -1;
    }
    panel.onShow?.(showOptions);
  }

  function selectTabFromKey(event: KeyboardEvent, tabId: string): void {
    const targetTab = findTabReachedByKey(event.key, tabId);
    if (!targetTab) return;
    event.preventDefault();
    if (targetTab.id !== activeTabId) activate(targetTab.id, { isFocusKept: true });
    buttons.get(targetTab.id)?.focus();
  }

  function findTabReachedByKey(key: string, tabId: string): Tab | undefined {
    const index = tabs.findIndex((tab) => tab.id === tabId);
    const targetIndexByKey: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: -1 };
    const targetIndex = targetIndexByKey[key];
    return targetIndex === undefined ? undefined : tabs.at(targetIndex % tabs.length);
  }

  function ensurePanel(tabId: string): Panel {
    const existingPanel = panels.get(tabId);
    if (existingPanel) return existingPanel;
    const tab = tabs.find((candidate) => candidate.id === tabId);
    if (!tab) throw new Error(`Unknown tab ${tabId}.`);
    const panel = tab.create();
    panel.element.id = `${idPrefix}-panel-${tabId}`;
    panel.element.classList.add('tab-panel');
    panel.element.setAttribute('role', 'tabpanel');
    panel.element.setAttribute('aria-labelledby', `${idPrefix}-tab-${tabId}`);
    buttons.get(tabId)?.setAttribute('aria-controls', panel.element.id);
    body.append(panel.element);
    panels.set(tabId, panel);
    return panel;
  }
}
