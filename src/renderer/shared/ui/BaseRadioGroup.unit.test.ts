import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import type { Theme } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseRadioGroup from './BaseRadioGroup.vue';
import type { SelectOption } from './fields.ts';

const THEMES: SelectOption<Theme>[] = [
  { value: 'system', label: text('settings.appearance.system') },
  { value: 'dark', label: text('settings.appearance.dark') },
  { value: 'light', label: text('settings.appearance.light') },
];
const THEME_GROUP = { legend: text('settings.appearance.theme'), hint: text('settings.appearance.systemHint'), options: THEMES };

describe('BaseRadioGroup', () => {
  it('groups its options under its legend, in the window language, with the option of its model checked', () => {
    renderComponent(BaseRadioGroup, { props: { ...THEME_GROUP, modelValue: 'dark' } }, { language: 'fr' });

    const group = within(screen.getByRole('group', { name: 'Thème', description: /suit le mode clair ou sombre de votre ordinateur/ }));

    expect(['Système', 'Sombre', 'Clair'].map((name) => group.getByRole<HTMLInputElement>('radio', { name }).checked)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('reports the option the user picks', async () => {
    const onUpdate = vi.fn();
    renderComponent(BaseRadioGroup, { props: { ...THEME_GROUP, modelValue: 'system', 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByRole('radio', { name: 'Light' }));

    expect(onUpdate).toHaveBeenLastCalledWith('light');
  });

  it('keeps its options apart from those of another group of the window', async () => {
    const TwoGroups = defineComponent(() => () => [
      h(BaseRadioGroup, { ...THEME_GROUP, modelValue: 'system' }),
      h(BaseRadioGroup, { ...THEME_GROUP, legend: text('settings.agents.appLanguage'), modelValue: 'dark' }),
    ]);
    renderComponent(TwoGroups);

    await userEvent.click(within(screen.getByRole('group', { name: 'Theme' })).getByRole('radio', { name: 'Light' }));

    expect(screen.getAllByRole<HTMLInputElement>('radio').map((radio) => radio.checked)).toEqual([false, false, true, false, true, false]);
  });

  it('holds the content of its slot after its options, in the group', () => {
    renderComponent(BaseRadioGroup, { props: { ...THEME_GROUP, modelValue: 'dark' }, slots: { default: () => h('p', 'Weekly fields') } });

    expect(within(screen.getByRole('group', { name: 'Theme' })).getByText('Weekly fields')).toBeDefined();
  });

  it('passes disabled to its fieldset, which turns every option off in the browser', () => {
    renderComponent(BaseRadioGroup, { props: { ...THEME_GROUP, modelValue: 'dark' }, attrs: { disabled: true } });

    // happy-dom does not pass the disabled state of a fieldset on to its controls, as browsers do.
    expect(screen.getByRole('group', { name: 'Theme' }).matches(':disabled')).toBe(true);
  });

  it('takes the type of the values of its options for its model, such as a theme', () => {
    type ThemeGroupProps = Parameters<typeof BaseRadioGroup<Theme>>[0];

    expectTypeOf<ThemeGroupProps['modelValue']>().toEqualTypeOf<Theme>();
    expectTypeOf<NonNullable<ThemeGroupProps['onUpdate:modelValue']>>().parameter(0).toEqualTypeOf<Theme>();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseRadioGroup, { props: { ...THEME_GROUP, modelValue: 'dark' } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
