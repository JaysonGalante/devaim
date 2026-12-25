import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, useTemplateRef } from 'vue';
import { rawText, text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseButton from '../actions/BaseButton.vue';
import BaseCard from './BaseCard.vue';
import BasePill from '../messages/BasePill.vue';
import type { TitleHandle } from './layouts.ts';

describe('BaseCard', () => {
  it('shows its title as a heading, with its count, and its actions and content under it, in the window language', () => {
    renderComponent(
      BaseCard,
      {
        props: { title: text('settings.memories.title'), count: 3, titleId: 'memories-title' },
        slots: { actions: () => h(BaseButton, { label: text('common.save') }), default: () => h('p', 'Remember the release day') },
      },
      { language: 'fr' },
    );

    const heading = screen.getByRole('heading', { level: 3, name: 'Mémoires 3' });

    expect({
      id: heading.id,
      action: within(heading.parentElement ?? document.body).getByRole('button', { name: 'Enregistrer' }).textContent,
      content: screen.getByText('Remember the release day').tagName,
    }).toEqual({ id: 'memories-title', action: 'Enregistrer', content: 'P' });
  });

  it('is a region named by its label when it has no title', () => {
    renderComponent(BaseCard, {
      props: { label: text('settings.memories.title') },
      slots: { default: () => h('p', 'Remember the release day') },
    });

    expect({ region: screen.getByRole('region', { name: 'Memories' }).textContent, heading: screen.queryByRole('heading') }).toEqual({
      region: 'Remember the release day',
      heading: null,
    });
  });

  it('shows a count given as a text or as data as it is', () => {
    renderComponent(BaseCard, { props: { title: text('settings.memories.title'), count: rawText('12+') } });

    expect(screen.getByRole('heading', { name: 'Memories 12+' })).toBeDefined();
  });

  it('shows a title made of more than words, such as a pill, from its title slot, with its count in the heading', () => {
    renderComponent(BaseCard, {
      props: { count: 2 },
      slots: { title: () => [h('span', 'main'), h(BasePill, { label: text('common.running'), tone: 'accent' })] },
    });

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('mainRunning2');
  });

  it('gives the focus to its title, a heading of the level it is given, through its template ref', async () => {
    const Screen = defineComponent(() => {
      const card = useTemplateRef<TitleHandle>('card');
      return () => [
        h(BaseCard, { ref: 'card', title: text('settings.memories.title'), titleLevel: 2, isTitleFocusable: true }),
        h('button', { type: 'button', onClick: () => card.value?.focusTitle() }, 'Focus'),
      ];
    });
    renderComponent(Screen);

    await userEvent.click(screen.getByRole('button', { name: 'Focus' }));

    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Memories' }));
  });

  it('has no header when its title is empty', () => {
    renderComponent(BaseCard, { props: { title: '' }, slots: { default: () => h('p', 'Remember the release day') } });

    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseCard, {
      props: { title: text('settings.memories.title'), count: 3 },
      slots: { actions: () => h(BaseButton, { label: text('common.save') }), default: () => h('p', 'Remember the release day') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
