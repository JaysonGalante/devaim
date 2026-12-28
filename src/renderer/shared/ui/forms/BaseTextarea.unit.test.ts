import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, shallowRef } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseField from './BaseField.vue';
import BaseTextarea from './BaseTextarea.vue';
import type { TextareaHandle } from './fields.ts';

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

  it('takes the focus when its screen asks for it', () => {
    const field = shallowRef<TextareaHandle | null>(null);
    renderComponent(
      defineComponent(() => () => h(BaseTextarea, { ref: field, modelValue: '', label: text('scheduling.taskDialog.prompt') })),
    );

    field.value?.focus();

    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Prompt' }));
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseTextarea, { props: { modelValue: 'Release', label: text('scheduling.taskDialog.prompt') } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
