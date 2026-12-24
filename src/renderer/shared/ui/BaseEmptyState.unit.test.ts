import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseEmptyState from './BaseEmptyState.vue';

describe('BaseEmptyState', () => {
  it('shows what is missing and how to add it, in the window language', () => {
    renderComponent(
      BaseEmptyState,
      { props: { message: text('dri.mockups.noLink'), hint: text('dri.mockups.noLinkHint') } },
      { language: 'fr' },
    );

    expect([
      screen.getByText('Aucun lien Figma dans le ticket ni dans les pages Confluence.').tagName,
      screen.getByText('Ajoutez un lien Figma au ticket ou à une page Confluence, puis rafraîchissez le ticket ou synchronisez les pages.')
        .className,
    ]).toEqual(['P', 'muted']);
  });

  it('shows its message alone when it has no hint', () => {
    const { container } = renderComponent(BaseEmptyState, { props: { message: text('settings.memories.deleted') } });

    expect(container.textContent).toBe('The memory was deleted.');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseEmptyState, {
      props: { message: text('dri.mockups.noLink'), hint: text('dri.mockups.noLinkHint') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
