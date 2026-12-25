import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseInlineField from './BaseInlineField.vue';
import BaseSelect from './BaseSelect.vue';

const ModelField = defineComponent(
  () => () =>
    h(
      BaseInlineField,
      { label: text('shared.modelPicker.model') },
      { default: () => h(BaseSelect, { modelValue: 'opus', options: [{ value: 'opus', label: 'claude-agent/opus' }] }) },
    ),
);

describe('BaseInlineField', () => {
  it('names its control by its label, in the window language', () => {
    renderComponent(ModelField, {}, { language: 'fr' });

    expect(screen.getByRole('combobox', { name: 'Modèle' })).toBeDefined();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(ModelField);

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
