import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseField from './BaseField.vue';
import BaseTextarea from './BaseTextarea.vue';

describe('BaseTextarea', () => {
  it('is named by its field and reports what the user types, line breaks included', async () => {
    const onUpdate = vi.fn();
    const PromptField = defineComponent(
      () => () =>
        h(
          BaseField,
          { label: text('scheduling.taskDialog.prompt') },
          { default: () => h(BaseTextarea, { modelValue: '', 'onUpdate:modelValue': onUpdate }) },
        ),
    );
    renderComponent(PromptField);

    await userEvent.type(screen.getByRole('textbox', { name: 'Prompt' }), 'Release{Enter}Monday');

    expect(onUpdate).toHaveBeenLastCalledWith('Release\nMonday');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseTextarea, { props: { modelValue: 'Release', label: text('scheduling.taskDialog.prompt') } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
