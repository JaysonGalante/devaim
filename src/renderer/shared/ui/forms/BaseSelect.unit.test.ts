import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, useTemplateRef } from 'vue';
import { rawText, text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseSelect from './BaseSelect.vue';
import type { SelectHandle, SelectOption } from './fields.ts';

const THEMES: SelectOption<string>[] = [
  { value: 'system', label: text('settings.appearance.system') },
  { value: 'dark', label: text('settings.appearance.dark') },
  { value: 'light', label: text('settings.appearance.light') },
];

describe('BaseSelect', () => {
  it('lists its options in the window language, and shows the one of its model', () => {
    renderComponent(
      BaseSelect,
      { props: { modelValue: 'dark', options: THEMES, label: text('settings.appearance.theme') } },
      { language: 'fr' },
    );

    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Thème' });

    expect({ options: screen.getAllByRole('option').map((option) => option.textContent), value: select.value }).toEqual({
      options: ['Système', 'Sombre', 'Clair'],
      value: 'dark',
    });
  });

  it('reports the option the user picks', async () => {
    const onUpdate = vi.fn();
    renderComponent(BaseSelect, {
      props: { modelValue: 'system', options: THEMES, label: text('settings.appearance.theme'), 'onUpdate:modelValue': onUpdate },
    });

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Theme' }), 'Light');

    expect(onUpdate).toHaveBeenLastCalledWith('light');
  });

  it('lists its groups after its options, each under its name in the window language, and shows an option of a group', () => {
    renderComponent(
      BaseSelect,
      {
        props: {
          modelValue: 'claude-agent/opus',
          options: [{ value: '', label: text('shared.modelPicker.openCodeDefault') }],
          groups: [
            { label: 'openai', options: [{ value: 'openai/gpt-5', label: 'GPT-5' }] },
            { label: text('domain.providers.claudeAgent.label'), options: [{ value: 'claude-agent/opus', label: rawText('Opus 5.5') }] },
          ],
          label: text('shared.modelPicker.model'),
        },
      },
      { language: 'fr' },
    );

    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Modèle' });

    expect({
      children: [...select.children].map((child) =>
        child instanceof HTMLOptGroupElement
          ? { group: child.label, options: [...child.children].map((option) => option.textContent) }
          : child.textContent,
      ),
      value: select.value,
    }).toEqual({
      children: [
        'Par défaut (OpenCode)',
        { group: 'openai', options: ['GPT-5'] },
        { group: 'Claude Code (via OpenCode)', options: ['Opus 5.5'] },
      ],
      value: 'claude-agent/opus',
    });
  });

  it('reports the option of a group the user picks', async () => {
    const onUpdate = vi.fn();
    renderComponent(BaseSelect, {
      props: {
        modelValue: '',
        options: [{ value: '', label: text('shared.modelPicker.openCodeDefault') }],
        groups: [{ label: 'openai', options: [{ value: 'openai/gpt-5', label: 'GPT-5' }] }],
        label: text('shared.modelPicker.model'),
        'onUpdate:modelValue': onUpdate,
      },
    });

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Model' }), 'GPT-5');

    expect(onUpdate).toHaveBeenLastCalledWith('openai/gpt-5');
  });

  it('shows data as it is', () => {
    renderComponent(BaseSelect, {
      props: {
        modelValue: 'en',
        options: [
          { value: 'en', label: rawText('English') },
          { value: 'fr', label: 'Français' },
        ],
        label: text('settings.agents.appLanguage'),
      },
    });

    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['English', 'Français']);
  });

  it.each([
    { isNarrow: false, classes: 'select' },
    { isNarrow: true, classes: 'select select-narrow' },
  ])('draws the shared select styles, narrow: $isNarrow', ({ isNarrow, classes }) => {
    renderComponent(BaseSelect, { props: { modelValue: 'dark', options: THEMES, label: text('settings.appearance.theme'), isNarrow } });

    expect(screen.getByRole('combobox', { name: 'Theme' }).className).toBe(classes);
  });

  it('takes the focus when a screen gives it through its template ref, such as the first field of a form as it shows', async () => {
    const Form = defineComponent(() => {
      const theme = useTemplateRef<SelectHandle>('theme');
      return () =>
        h('form', [
          h(BaseSelect, { modelValue: 'dark', options: THEMES, label: text('settings.appearance.title') }),
          h(BaseSelect, { ref: 'theme', modelValue: 'dark', options: THEMES, label: text('settings.appearance.theme') }),
          h('button', { type: 'button', onClick: () => theme.value?.focus() }, 'Focus'),
        ]);
    });
    renderComponent(Form);

    await userEvent.click(screen.getByRole('button', { name: 'Focus' }));

    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Theme' }));
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseSelect, {
      props: { modelValue: 'dark', options: THEMES, label: text('settings.appearance.theme') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
