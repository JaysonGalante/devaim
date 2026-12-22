import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseCheckboxGroup from './BaseCheckboxGroup.vue';
import type { SelectOption } from './fields.ts';

// Sunday comes last, as in a week that starts on Monday, and its value, 0, is falsy.
const DAYS: SelectOption<number>[] = [
  { value: 1, label: text('scheduling.schedule.mondayShort') },
  { value: 2, label: text('scheduling.schedule.tuesdayShort') },
  { value: 0, label: text('scheduling.schedule.sundayShort') },
];
const DAY_GROUP = { label: text('scheduling.taskDialog.days'), options: DAYS };

describe('BaseCheckboxGroup', () => {
  it('names the group and its options in the window language, with those of its model checked', () => {
    renderComponent(BaseCheckboxGroup, { props: { ...DAY_GROUP, modelValue: [0, 2] } }, { language: 'fr' });

    const row = screen.getByRole('group', { name: 'Jours' });
    const group = within(row);

    expect(['lun', 'mar', 'dim'].map((name) => group.getByRole<HTMLInputElement>('checkbox', { name }).checked)).toEqual([
      false,
      true,
      true,
    ]);
    // The styles of the fields read these classes.
    expect([row, ...row.children].map(({ className }) => className)).toEqual(['checkbox-row', ...DAYS.map(() => 'checkbox-option')]);
  });

  it.each([
    { checked: [2], click: 'Mon', reported: [1, 2] },
    { checked: [2], click: 'Sun', reported: [2, 0] },
    { checked: [1, 2, 0], click: 'Tue', reported: [1, 0] },
    { checked: [0, 1], click: 'Tue', reported: [1, 2, 0] },
    { checked: [0], click: 'Sun', reported: [] },
  ])(
    'reports the values checked in the order of the options: $click clicked with $checked checked',
    async ({ checked, click, reported }) => {
      const onUpdate = vi.fn();
      renderComponent(BaseCheckboxGroup, { props: { ...DAY_GROUP, modelValue: checked, 'onUpdate:modelValue': onUpdate } });

      await userEvent.click(screen.getByText(click));

      expect(onUpdate.mock.calls).toEqual([[reported]]);
    },
  );

  it('takes the type of the values of its options for its model, such as the numbers of the days', () => {
    type DayGroupProps = Parameters<typeof BaseCheckboxGroup<1 | 2>>[0];

    expectTypeOf<DayGroupProps['modelValue']>().toEqualTypeOf<readonly (1 | 2)[]>();
    expectTypeOf<NonNullable<DayGroupProps['onUpdate:modelValue']>>().parameter(0).toEqualTypeOf<readonly (1 | 2)[]>();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseCheckboxGroup, { props: { ...DAY_GROUP, modelValue: [1] } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
