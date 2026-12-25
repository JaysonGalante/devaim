import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { h } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseBanner from './BaseBanner.vue';
import BaseButton from '../actions/BaseButton.vue';

describe('BaseBanner', () => {
  it.each<{ tone: 'info' | 'warning' | 'danger'; role: 'status' | 'alert'; classes: string }>([
    { tone: 'info', role: 'status', classes: 'banner' },
    { tone: 'warning', role: 'status', classes: 'banner banner-inline' },
    { tone: 'danger', role: 'alert', classes: 'banner banner-danger' },
  ])('says its $tone message as a $role, in the window language', ({ tone, role, classes }) => {
    renderComponent(BaseBanner, { props: { message: text('shared.markdown.agentChanged'), tone } }, { language: 'fr' });

    const region = screen.getByRole(role);

    expect({ text: region.textContent, classes: region.firstElementChild?.className }).toEqual({
      text: "L'agent a modifié ce fichier pendant que vous le modifiiez.",
      classes,
    });
  });

  it('shows its actions next to its message', () => {
    renderComponent(BaseBanner, {
      props: { message: text('shared.markdown.agentChanged') },
      slots: { actions: () => h(BaseButton, { label: text('common.close'), variant: 'quiet' }) },
    });

    expect(screen.getByRole('status').contains(screen.getByRole('button', { name: 'Close' }))).toBe(true);
  });

  it.each<{ tone: 'info' | 'danger'; role: 'status' | 'alert' }>([
    { tone: 'info', role: 'status' },
    { tone: 'danger', role: 'alert' },
  ])(
    'keeps its $role region in the page, with no banner, while there is no message, so the next one is announced',
    async ({ tone, role }) => {
      const view = renderComponent(BaseBanner, {
        props: { message: null, tone },
        slots: { actions: () => h(BaseButton, { label: text('common.close') }) },
      });
      const region = screen.getByRole(role);
      const contentBefore = region.textContent;

      await view.rerender({ message: text('shared.markdown.agentChanged'), tone });

      expect({ contentBefore, contentAfter: region.textContent, isSameRegion: screen.getByRole(role) === region }).toEqual({
        contentBefore: '',
        contentAfter: 'The agent changed this file while you were editing it.Close',
        isSameRegion: true,
      });
    },
  );

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseBanner, {
      props: { message: text('shared.markdown.agentChanged'), tone: 'warning' },
      slots: { actions: () => h(BaseButton, { label: text('common.close') }) },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
