import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BasePillButton from './BasePillButton.vue';

describe('BasePillButton', () => {
  it('is a button named by its label, in the window language', () => {
    renderComponent(BasePillButton, { props: { label: text('common.running') } }, { language: 'fr' });

    expect(screen.getByRole('button', { name: 'En cours' })).toBeDefined();
  });

  it('reports a click', async () => {
    const onClick = vi.fn();
    renderComponent(BasePillButton, { props: { label: 'qwen3-coder:30b', onClick } });

    await userEvent.click(screen.getByRole('button', { name: 'qwen3-coder:30b' }));

    expect(onClick).toHaveBeenCalledOnce();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BasePillButton, { props: { label: 'qwen3-coder:30b' } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
