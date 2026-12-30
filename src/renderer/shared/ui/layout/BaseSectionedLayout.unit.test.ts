import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref, useTemplateRef } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseSectionedLayout from './BaseSectionedLayout.vue';
import type { SectionPart, SectionedLayoutHandle } from './layouts.ts';

type SectionId = 'appearance' | 'memories' | 'about';

const SECTIONS: SectionPart<SectionId>[] = [
  { id: 'appearance', label: text('settings.appearance.title') },
  { id: 'memories', label: text('settings.memories.title') },
  { id: 'about', label: text('settings.about.title') },
];

describe('BaseSectionedLayout', () => {
  it('shows its header, a navigation of its sections that marks the one selected, and the content of that section', () => {
    renderLayout({ initial: 'memories', language: 'fr' });

    const navigation = screen.getByRole('navigation', { name: 'Sections des paramètres' });

    expect({
      header: screen.getByRole('heading', { level: 1 }).textContent,
      sections: within(navigation)
        .getAllByRole('button')
        .map((button) => [button.textContent, button.getAttribute('aria-current')]),
      content: visibleSections(),
    }).toEqual({
      header: 'Paramètres',
      sections: [
        ['Apparence', 'false'],
        ['Mémoires', 'page'],
        ['À propos', 'false'],
      ],
      content: ['Memories section'],
    });
  });

  // The styles of the navigation read these classes: the section selected is the only one tinted.
  it('draws the section selected apart from the others in the navigation', () => {
    renderLayout({ initial: 'memories' });

    const navigation = screen.getByRole('navigation');

    expect({
      navigation: navigation.className,
      sections: within(navigation)
        .getAllByRole('button')
        .map((button) => button.className),
    }).toEqual({
      navigation: 'settings-nav',
      sections: ['settings-nav-item', 'settings-nav-item is-selected', 'settings-nav-item'],
    });
  });

  it('selects the first section when its model holds an unknown id, as a stored section that no longer exists', () => {
    renderLayout({ initial: 'gone' as SectionId });

    expect({ current: screen.getByRole('button', { current: 'page' }).textContent, content: visibleSections() }).toEqual({
      current: 'Appearance',
      content: ['Appearance section'],
    });
  });

  it('shows the section the user picks, and no other', async () => {
    const { selected } = renderLayout({ initial: 'appearance' });

    await userEvent.click(screen.getByRole('button', { name: 'About' }));

    expect({ selected: selected.value, content: visibleSections() }).toEqual({ selected: 'about', content: ['About section'] });
  });

  it('reports each time a section shows: on mount, when picked, the selected one included, and when the screen selects it', async () => {
    const { selected, shows } = renderLayout({ initial: 'appearance' });

    await userEvent.click(screen.getByRole('button', { name: 'About' }));
    await userEvent.click(screen.getByRole('button', { name: 'About' }));
    selected.value = 'memories';
    await nextTick();

    expect(shows.mock.calls).toEqual([['appearance'], ['about'], ['about'], ['memories']]);
  });

  it('keeps a section, with its state, while another one shows', async () => {
    renderLayout({ initial: 'memories' });

    await userEvent.type(screen.getByRole('textbox', { name: 'Search the memories' }), 'release');
    await userEvent.click(screen.getByRole('button', { name: 'About' }));
    await userEvent.click(screen.getByRole('button', { name: 'Memories' }));

    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Search the memories' }).value).toBe('release');
  });

  it('makes its content a focusable region named after the section shown, when asked, for the keyboard to scroll it', async () => {
    renderLayout({ initial: 'about', isContentFocusable: true });
    const tabIndex = screen.getByRole('region', { name: 'About' }).tabIndex;

    await userEvent.click(screen.getByRole('button', { name: 'Memories' }));

    expect({ tabIndex, name: screen.getByRole('region').getAttribute('aria-label') }).toEqual({ tabIndex: 0, name: 'Memories' });
  });

  it('scrolls the content back to the top on a new section', async () => {
    const { selected } = renderLayout({ initial: 'memories', isContentFocusable: true });
    const content = screen.getByRole('region');
    content.scrollTop = 300;

    selected.value = 'about';
    await nextTick();
    await nextTick();

    expect(content.scrollTop).toBe(0);
  });

  it('gives the focus to the name of a section in the navigation, for its screen, selected or not, and leaves it for an unknown one', async () => {
    renderLayout({ initial: 'appearance' });

    await userEvent.click(screen.getByRole('button', { name: 'Focus memories' }));
    const focused = document.activeElement;
    await userEvent.click(screen.getByRole('button', { name: 'Focus gone' }));

    expect({
      focused: focused?.textContent,
      selected: screen.getByRole('button', { current: 'page' }).textContent,
      focusedByUnknown: document.activeElement?.textContent,
    }).toEqual({ focused: 'Memories', selected: 'Appearance', focusedByUnknown: 'Focus gone' });
  });

  it('renders optional icons, descriptions linked by aria-describedby, and bottom-pinned sections in a footer', async () => {
    const richSections: SectionPart<SectionId>[] = [
      { id: 'appearance', label: 'Appearance', icon: 'palette', description: 'App theme & code themes' },
      { id: 'memories', label: 'Memories', icon: 'sparkle' },
      { id: 'about', label: 'About', icon: 'info', isPinnedBottom: true },
    ];
    const { container } = renderComponent(BaseSectionedLayout<SectionId>, {
      props: { sections: richSections, navLabel: text('settings.view.navLabel'), modelValue: 'appearance' },
      slots: { appearance: () => h('p', 'Appearance section') },
    });

    const navigation = screen.getByRole('navigation');
    const appearance = screen.getByRole('button', { name: 'Appearance' });
    const about = screen.getByRole('button', { name: 'About' });

    expect({
      description: appearance.getAttribute('aria-describedby')
        ? document.getElementById(appearance.getAttribute('aria-describedby') ?? '')?.textContent
        : null,
      isAboutInFooter: Boolean(about.closest('.settings-nav-footer')),
      icons: navigation.querySelectorAll('.settings-nav-icon').length,
      violations: await listAxeViolations(container),
    }).toEqual({
      description: 'App theme & code themes',
      isAboutInFooter: true,
      icons: 3,
      violations: [],
    });
  });

  it('scrolls the content and nested tab panels back to the top through scrollContentToTop()', () => {
    const layoutRef = ref<SectionedLayoutHandle | null>(null);
    const { container } = renderComponent(
      defineComponent({
        setup: () => () =>
          h(
            BaseSectionedLayout<SectionId>,
            { ref: layoutRef, sections: SECTIONS, navLabel: text('settings.view.navLabel'), modelValue: 'appearance' },
            { appearance: () => h('div', { class: 'tab-panel' }, 'Panel') },
          ),
      }),
    );
    const content = container.querySelector<HTMLElement>('.settings-content');
    const tabPanel = container.querySelector<HTMLElement>('.tab-panel');
    if (!content || !tabPanel) throw new Error('Expected content and tab panel elements.');
    content.scrollTop = 180;
    tabPanel.scrollTop = 95;

    layoutRef.value?.scrollContentToTop();

    expect({ contentScrollTop: content.scrollTop, tabPanelScrollTop: tabPanel.scrollTop }).toEqual({
      contentScrollTop: 0,
      tabPanelScrollTop: 0,
    });
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseSectionedLayout, {
      props: { sections: SECTIONS, navLabel: text('settings.view.navLabel'), modelValue: 'about' },
      slots: { about: () => h('p', 'About section') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});

function visibleSections(): Array<string | null> {
  return screen
    .getAllByText(/section$/)
    .filter((section) => !section.closest('[hidden]'))
    .map((section) => section.textContent);
}

function renderLayout({
  initial,
  language = 'en',
  isContentFocusable = false,
}: {
  initial: SectionId;
  language?: Language;
  isContentFocusable?: boolean;
}) {
  const selected = ref<SectionId>(initial);
  const shows = vi.fn();
  const Layout = defineComponent(() => {
    const layout = useTemplateRef<SectionedLayoutHandle>('layout');
    const buildFocusButton = (sectionId: string) =>
      h('button', { type: 'button', onClick: () => layout.value?.focusSection(sectionId) }, `Focus ${sectionId}`);
    return () => [
      buildFocusButton('memories'),
      buildFocusButton('gone'),
      h(
        BaseSectionedLayout<SectionId>,
        {
          ref: 'layout',
          sections: SECTIONS,
          navLabel: text('settings.view.navLabel'),
          isContentFocusable,
          modelValue: selected.value,
          'onUpdate:modelValue': (value: SectionId) => (selected.value = value),
          onShow: shows,
        },
        {
          header: () => h('h1', language === 'fr' ? 'Paramètres' : 'Settings'),
          appearance: () => h('p', 'Appearance section'),
          memories: () => [h('p', 'Memories section'), h('input', { 'aria-label': 'Search the memories' })],
          about: () => h('p', 'About section'),
        },
      ),
    ];
  });
  renderComponent(Layout, {}, { language });
  return { selected, shows };
}
