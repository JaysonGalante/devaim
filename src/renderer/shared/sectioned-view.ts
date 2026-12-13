import { h, setChildren } from './dom.ts';
import { readStoredValue, storeValue } from './local-preferences.ts';
import type { Panel } from './panel.ts';

export interface Section {
  id: string;
  label: string;
  create(): Panel;
}

export interface View {
  element: HTMLElement;
  show(): void;
  hide(): void;
}

export function createSectionedView({
  header,
  sections,
  storageKey,
  navLabel,
}: {
  header: HTMLElement;
  sections: Section[];
  storageKey: string;
  navLabel: string;
}): View {
  const panels = new Map<string, Panel>();
  const storedSectionId = readStoredValue(storageKey);
  let activeSectionId =
    sections.some((section) => section.id === storedSectionId) && storedSectionId ? storedSectionId : (sections[0]?.id ?? '');
  const nav = h('nav', { class: 'settings-nav', 'aria-label': navLabel });
  const content = h('div', { class: 'settings-content' });
  const element = h('section', { class: 'settings-view', hidden: true }, header, h('div', { class: 'settings-body' }, nav, content));

  return {
    element,
    show() {
      element.hidden = false;
      activate(activeSectionId);
    },
    hide() {
      element.hidden = true;
    },
  };

  function activate(sectionId: string): void {
    activeSectionId = sectionId;
    storeValue(storageKey, sectionId);
    const section = sections.find((candidate) => candidate.id === sectionId);
    if (!section) return;
    const panel = panels.get(sectionId) ?? section.create();
    panels.set(sectionId, panel);
    setChildren(content, panel.element);
    panel.onShow?.();
    setChildren(
      nav,
      sections.map((candidate) =>
        h(
          'button',
          {
            class: `settings-nav-item${candidate.id === sectionId ? ' is-selected' : ''}`,
            type: 'button',
            'aria-current': candidate.id === sectionId ? 'page' : 'false',
            onClick: () => activate(candidate.id),
          },
          candidate.label,
        ),
      ),
    );
  }
}
