import { h } from './dom.ts';
import type { Panel } from './panel.ts';

export interface Tab {
  id: string;
  label: string;
  create(): Panel;
}

export function createTabGroup(tabs: Tab[], { initialTabId, label }: { initialTabId?: string; label: string }) {
  const panels = new Map<string, Panel>();
  const buttons = new Map(
    tabs.map((tab) => [tab.id, h('button', { class: 'tab', role: 'tab', type: 'button', onClick: () => activate(tab.id) }, tab.label)]),
  );
  const body = h('div', { class: 'tab-body' });
  let activeTabId = initialTabId ?? tabs[0]?.id ?? '';
  const element = h(
    'div',
    { class: 'tab-group' },
    h('div', { class: 'tab-strip', role: 'tablist', 'aria-label': label }, [...buttons.values()]),
    body,
  );
  activate(activeTabId);

  return { element, activate, showActive: () => panels.get(activeTabId)?.onShow?.() };

  function activate(tabId: string): void {
    activeTabId = tabId;
    const panel = ensurePanel(tabId);
    for (const [id, candidate] of panels) candidate.element.hidden = id !== tabId;
    for (const [id, button] of buttons) {
      button.classList.toggle('is-active', id === tabId);
      button.setAttribute('aria-selected', String(id === tabId));
    }
    panel.onShow?.();
  }

  function ensurePanel(tabId: string): Panel {
    const existingPanel = panels.get(tabId);
    if (existingPanel) return existingPanel;
    const tab = tabs.find((candidate) => candidate.id === tabId);
    if (!tab) throw new Error(`Unknown tab ${tabId}.`);
    const panel = tab.create();
    panel.element.classList.add('tab-panel');
    panel.element.setAttribute('role', 'tabpanel');
    body.append(panel.element);
    panels.set(tabId, panel);
    return panel;
  }
}
