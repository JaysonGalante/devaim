import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { h } from 'vue';
import { rawText, text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseButton from '../actions/BaseButton.vue';
import BaseToolbar from './BaseToolbar.vue';

const ACTIONS = {
  default: () => [h(BaseButton, { label: text('common.save'), variant: 'primary' }), h(BaseButton, { label: text('common.close') })],
};

describe('BaseToolbar', () => {
  it('shows its title and its actions, in their order', () => {
    renderComponent(BaseToolbar, { props: { title: rawText('docs/brief.md'), titleId: 'brief-title' }, slots: ACTIONS });

    expect({
      titleId: screen.getByText('docs/brief.md').id,
      actions: screen.getAllByRole('button').map((button) => button.textContent),
    }).toEqual({
      titleId: 'brief-title',
      actions: ['Save', 'Close'],
    });
  });

  it('holds a control in place of its title', () => {
    renderComponent(BaseToolbar, { slots: { ...ACTIONS, title: () => h('input', { 'aria-label': 'Branch' }) } });

    const control = screen.getByRole('textbox', { name: 'Branch' });

    expect(control.nextElementSibling?.contains(screen.getByRole('button', { name: 'Save' }))).toBe(true);
    expect(control.parentElement?.querySelector('.panel-toolbar-title')).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseToolbar, { props: { title: rawText('docs/brief.md') }, slots: ACTIONS });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
