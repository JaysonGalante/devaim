import type { ViewShow } from '#renderer/app/islands.ts';
import type { Text } from '#shared/i18n/text.ts';
import { h, setAttributeText, setChildren } from './dom.ts';
import { readStoredValue, storeValue } from './local-preferences.ts';
import type { Panel } from './panel.ts';

export interface Section {
  id: string;
  label: Text | string;
  create(): Panel;
}

export interface View {
  element: HTMLElement;
  show(sectionId?: string, options?: Partial<ViewShow>): void;
  hide(): void;
}

export function createSectionedView({
  header,
  sections,
  storageKey,
  navLabel,
  isContentFocusable = false,
}: {
  header: HTMLElement;
  sections: Section[];
  storageKey: string;
  navLabel: Text | string;
  isContentFocusable?: boolean;
}): View {
  const panels = new Map<string, Panel>();
  const storedSectionId = readStoredValue(storageKey);
  let activeSectionId =
    sections.some((section) => section.id === storedSectionId) && storedSectionId ? storedSectionId : (sections[0]?.id ?? '');
  const navButtons = new Map(
    sections.map((section) => [
      section.id,
      h('button', { class: 'settings-nav-item', type: 'button', onClick: () => activate(section.id) }, section.label),
    ]),
  );
  const nav = h('nav', { class: 'settings-nav', 'aria-label': navLabel }, [...navButtons.values()]);
  const content = h('div', { class: 'settings-content', ...(isContentFocusable && { tabindex: '0', role: 'region' }) });
  const element = h('section', { class: 'settings-view', hidden: true }, header, h('div', { class: 'settings-body' }, nav, content));

  return {
    element,
    show(sectionId = activeSectionId) {
      element.hidden = false;
      activate(sectionId);
    },
    hide() {
      element.hidden = true;
    },
  };

  function activate(sectionId: string): void {
    const isNewSection = sectionId !== activeSectionId;
    activeSectionId = sectionId;
    storeValue(storageKey, sectionId);
    const section = sections.find((candidate) => candidate.id === sectionId);
    if (!section) return;
    const panel = panels.get(sectionId) ?? section.create();
    panels.set(sectionId, panel);
    setChildren(content, panel.element);
    if (isNewSection) content.scrollTop = 0;
    if (isContentFocusable) setAttributeText(content, 'aria-label', section.label);
    panel.onShow?.();
    for (const [candidateId, button] of navButtons) {
      button.classList.toggle('is-selected', candidateId === sectionId);
      button.setAttribute('aria-current', candidateId === sectionId ? 'page' : 'false');
    }
  }
}
