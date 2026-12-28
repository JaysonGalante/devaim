import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { rawText, text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BasePill from './BasePill.vue';
import type { Tone } from './tones.ts';

describe('BasePill', () => {
  it('shows its label in the window language', () => {
    renderComponent(BasePill, { props: { label: text('common.running'), tone: 'accent' } }, { language: 'fr' });

    expect(screen.getByText('En cours')).toBeDefined();
  });

  it.each<{ tone: Tone | undefined; classes: string }>([
    { tone: undefined, classes: 'pill' },
    { tone: 'success', classes: 'pill tone-success' },
    { tone: 'danger', classes: 'pill tone-danger' },
  ])('draws the $tone tone with the shared pill styles', ({ tone, classes }) => {
    renderComponent(BasePill, { props: { label: rawText('MCP'), tone } });

    expect(screen.getByText('MCP').className).toBe(classes);
  });

  it('draws a mark before its label', () => {
    const { container } = renderComponent(BasePill, { props: { label: rawText('Go') }, slots: { before: '<i>mark</i>' } });

    expect(container.querySelector('.pill')?.innerHTML).toBe('<i>mark</i>Go');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BasePill, { props: { label: text('common.running'), tone: 'success' } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
