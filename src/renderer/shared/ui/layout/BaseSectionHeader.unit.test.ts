import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { h } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseButton from '../actions/BaseButton.vue';
import BaseSectionHeader from './BaseSectionHeader.vue';

const ACTIONS = {
  default: () => [h(BaseButton, { label: text('common.refresh'), variant: 'quiet' }), h(BaseButton, { label: text('common.save') })],
};

describe('BaseSectionHeader', () => {
  it('shows the title of the section as its second-level heading, in the window language, then its actions in their order', () => {
    renderComponent(BaseSectionHeader, { props: { title: text('settings.history.title') }, slots: ACTIONS }, { language: 'fr' });

    expect({
      heading: screen.getByRole('heading', { level: 2 }).textContent,
      actions: screen.getAllByRole('button').map((button) => button.textContent),
    }).toEqual({
      heading: 'Historique',
      actions: ['Rafraîchir', 'Enregistrer'],
    });
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseSectionHeader, { props: { title: text('settings.history.title') }, slots: ACTIONS });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
