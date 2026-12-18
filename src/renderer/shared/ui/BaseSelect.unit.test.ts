import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { rawText, text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseSelect from './BaseSelect.vue';
import type { SelectOption } from './fields.ts';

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

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseSelect, {
      props: { modelValue: 'dark', options: THEMES, label: text('settings.appearance.theme') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
