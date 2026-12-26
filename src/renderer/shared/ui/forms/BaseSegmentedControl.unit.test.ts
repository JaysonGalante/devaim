import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { type Ref, defineComponent, h, shallowRef } from 'vue';
import type { Theme } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseSegmentedControl from './BaseSegmentedControl.vue';
import type { SelectOption } from './fields.ts';

const THEMES: SelectOption<Theme>[] = [
  { value: 'system', label: text('settings.appearance.system') },
  { value: 'dark', label: text('settings.appearance.dark') },
  { value: 'light', label: text('settings.appearance.light') },
];
const CONTROL = { label: text('settings.appearance.theme'), options: THEMES };

const listChecked = () => screen.getAllByRole<HTMLInputElement>('radio').map((radio) => radio.checked);

describe('BaseSegmentedControl', () => {
  it('names the group and its options, in the window language, with the option of its model checked', () => {
    renderComponent(BaseSegmentedControl, { props: { ...CONTROL, modelValue: 'dark' } }, { language: 'fr' });

    const group = within(screen.getByRole('radiogroup', { name: 'Thème' }));

    expect(['Système', 'Sombre', 'Clair'].map((name) => group.getByRole<HTMLInputElement>('radio', { name }).checked)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('checks nothing while its model is null', () => {
    renderComponent(BaseSegmentedControl, { props: { ...CONTROL, modelValue: null } });

    expect(listChecked()).toEqual([false, false, false]);
  });

  it('reports the option that the user picks', async () => {
    const onUpdate = vi.fn();
    renderComponent(BaseSegmentedControl, { props: { ...CONTROL, modelValue: 'system', 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByText('Light'));

    expect(onUpdate.mock.calls).toEqual([['light']]);
  });

  it('keeps its options apart from those of another control of the window', async () => {
    const drawControl = (model: Ref<Theme | null>) =>
      h(BaseSegmentedControl<Theme>, {
        ...CONTROL,
        modelValue: model.value,
        'onUpdate:modelValue': (next: Theme | null) => {
          model.value = next;
        },
      });
    const TwoControls = defineComponent(() => {
      const models = [shallowRef<Theme | null>('system'), shallowRef<Theme | null>('dark')];
      return () => models.map(drawControl);
    });
    renderComponent(TwoControls);

    await userEvent.click(within(screen.getAllByRole('radiogroup')[0] as HTMLElement).getByRole('radio', { name: 'Light' }));

    expect(listChecked()).toEqual([false, false, true, false, true, false]);
  });

  it('keeps the place of the widest look of each option, so that a choice does not move the others', () => {
    const { container } = renderComponent(BaseSegmentedControl, { props: { ...CONTROL, modelValue: 'dark' } });

    expect([...container.querySelectorAll('.segment')].map((segment) => segment.getAttribute('data-label'))).toEqual([
      'System',
      'Dark',
      'Light',
    ]);
  });

  it('takes the type of the values of its options for its model', () => {
    type ControlProps = Parameters<typeof BaseSegmentedControl<Theme>>[0];

    expectTypeOf<ControlProps['modelValue']>().toEqualTypeOf<Theme | null>();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseSegmentedControl, { props: { ...CONTROL, modelValue: 'dark' } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
