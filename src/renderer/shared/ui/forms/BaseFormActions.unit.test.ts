import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { h } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseButton from '../actions/BaseButton.vue';
import BaseFormActions from './BaseFormActions.vue';

describe('BaseFormActions', () => {
  it('holds the buttons of a form, in their order', () => {
    renderComponent(BaseFormActions, {
      slots: {
        default: () => [h(BaseButton, { label: text('common.save'), variant: 'primary' }), h(BaseButton, { label: text('common.cancel') })],
      },
    });

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Save', 'Cancel']);
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseFormActions, { slots: { default: () => h(BaseButton, { label: text('common.save') }) } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
