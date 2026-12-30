import { screen, within } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, useTemplateRef } from 'vue';
import { rawText, text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseButton from '../actions/BaseButton.vue';
import BasePill from '../messages/BasePill.vue';
import BaseSubsectionHeader from './BaseSubsectionHeader.vue';
import type { TitleHandle } from './layouts.ts';

const ACTIONS = {
  default: () => [h(BaseButton, { label: text('common.refresh'), variant: 'quiet' }), h(BaseButton, { label: text('common.save') })],
};

describe('BaseSubsectionHeader', () => {
  it('shows its title as a third-level heading, in the window language, with its count, then its actions in their order', () => {
    renderComponent(
      BaseSubsectionHeader,
      { props: { title: text('settings.memories.newMemory'), titleId: 'new-memory', count: 3 }, slots: ACTIONS },
      { language: 'fr' },
    );

    const heading = screen.getByRole('heading', { level: 3 });

    expect({
      heading: heading.textContent,
      id: heading.id,
      actions: within(heading.parentElement ?? document.body)
        .getAllByRole('button')
        .map((button) => button.textContent),
    }).toEqual({ heading: 'Nouvelle mémoire3', id: 'new-memory', actions: ['Rafraîchir', 'Enregistrer'] });
  });

  it('shows a title given as data as it is, and a title made of more than words from its title slot', () => {
    renderComponent(BaseSubsectionHeader, { props: { title: rawText('keep-ci-green.md') } });
    renderComponent(BaseSubsectionHeader, {
      slots: { title: () => [h('span', 'main'), h(BasePill, { label: text('common.running'), tone: 'accent' })] },
    });

    expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['keep-ci-green.md', 'mainRunning']);
  });

  it('shows a count of 0, as any other count', () => {
    renderComponent(BaseSubsectionHeader, { props: { title: text('settings.memories.title'), count: 0 } });

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Memories0');
  });

  it('makes its title a heading of another level, with the same look', () => {
    renderComponent(BaseSubsectionHeader, { props: { title: text('settings.memories.title'), titleLevel: 2 } });

    expect(screen.getByRole('heading', { level: 2, name: 'Memories' }).className).toBe('card-title');
  });

  it('puts a class it is given on the header, around the title', () => {
    const { container } = renderComponent(BaseSubsectionHeader, {
      props: { title: rawText('keep-ci-green.md') },
      attrs: { class: 'mono' },
    });

    expect(container.firstElementChild?.className).toBe('card-header mono');
  });

  it.each([
    { isTitleFocusable: true, tabIndex: '-1', isFocused: true },
    { isTitleFocusable: false, tabIndex: null, isFocused: false },
  ])(
    'gives the focus to its title through its template ref only when the title can take it: $isTitleFocusable',
    async ({ isTitleFocusable, tabIndex, isFocused }) => {
      const Screen = defineComponent(() => {
        const header = useTemplateRef<TitleHandle>('header');
        return () => [
          h(BaseSubsectionHeader, { ref: 'header', title: text('domain.providers.claudeAgent.label'), isTitleFocusable }),
          h('button', { type: 'button', onClick: () => header.value?.focusTitle() }, 'Focus'),
        ];
      });
      renderComponent(Screen);
      const heading = screen.getByRole('heading', { level: 3, name: 'Claude Code (via OpenCode)' });

      await userEvent.click(screen.getByRole('button', { name: 'Focus' }));

      expect({ tabIndex: heading.getAttribute('tabindex'), isFocused: document.activeElement === heading }).toEqual({
        tabIndex,
        isFocused,
      });
    },
  );

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseSubsectionHeader, {
      props: { title: text('settings.memories.newMemory'), count: 3 },
      slots: ACTIONS,
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
