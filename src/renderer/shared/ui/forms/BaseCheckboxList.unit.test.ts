import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import type { ImportItemId } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseCheckboxList from './BaseCheckboxList.vue';
import type { CheckboxOption } from './fields.ts';

const ITEMS: CheckboxOption<ImportItemId>[] = [
  { value: 'memories', label: text('domain.importItems.memories.label'), hint: text('domain.importItems.memories.description') },
  { value: 'commands', label: text('domain.importItems.commands.label'), hint: text('domain.importItems.commands.description') },
  { value: 'agents', label: text('domain.importItems.agents.label'), hint: text('domain.importItems.agents.description') },
];

function readChecked(): boolean[] {
  return screen.getAllByRole<HTMLInputElement>('checkbox').map((checkbox) => checkbox.checked);
}

describe('BaseCheckboxList', () => {
  it('lists its options in the window language, each named by its label, described by its hint, and checked from the model', () => {
    renderComponent(BaseCheckboxList, { props: { options: ITEMS, modelValue: ['commands'] } }, { language: 'fr' });

    const list = within(screen.getByRole('list'));
    const commands = list.getByRole<HTMLInputElement>('checkbox', {
      name: 'Commandes personnalisées',
      description: 'Copiées comme commandes OpenCode.',
    });

    expect({ rows: list.getAllByRole('listitem').length, isCommandsChecked: commands.checked, checked: readChecked() }).toEqual({
      rows: 3,
      isCommandsChecked: true,
      checked: [false, true, false],
    });
  });

  it.each([
    { checked: ['agents'], click: 'Memories', reported: ['memories', 'agents'] },
    { checked: ['memories'], click: 'Subagents', reported: ['memories', 'agents'] },
    { checked: ['memories', 'commands', 'agents'], click: 'Custom commands', reported: ['memories', 'agents'] },
    { checked: ['agents', 'memories'], click: 'Custom commands', reported: ['memories', 'commands', 'agents'] },
  ] as const)(
    'reports the values checked in the order of the options: $click clicked with $checked checked',
    async ({ checked, click, reported }) => {
      const onUpdate = vi.fn();
      renderComponent(BaseCheckboxList, { props: { options: ITEMS, modelValue: checked, 'onUpdate:modelValue': onUpdate } });

      await userEvent.click(screen.getByRole('checkbox', { name: click }));

      expect(onUpdate.mock.calls).toEqual([[reported]]);
    },
  );

  it('checks an option when the user clicks its label or its hint', async () => {
    const onUpdate = vi.fn();
    renderComponent(BaseCheckboxList, { props: { options: ITEMS, modelValue: [], 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByText('Custom commands'));
    await userEvent.click(screen.getByText('Copied as OpenCode subagents.'));

    expect(onUpdate.mock.calls).toEqual([[['commands']], [['agents']]]);
  });

  it('lets the user check none of its disabled options', async () => {
    const onUpdate = vi.fn();
    const options = ITEMS.map((item) => ({ ...item, disabled: item.value === 'memories' }));
    renderComponent(BaseCheckboxList, { props: { options, modelValue: [], 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByRole('checkbox', { name: 'Memories' }));
    await userEvent.click(screen.getByText('Memories'));

    expect({
      disabled: screen.getAllByRole<HTMLInputElement>('checkbox').map((checkbox) => checkbox.disabled),
      updates: onUpdate.mock.calls,
    }).toEqual({ disabled: [true, false, false], updates: [] });
  });

  it('describes an option without a hint by nothing', () => {
    renderComponent(BaseCheckboxList, {
      props: { options: [{ value: 'memories', label: text('domain.importItems.memories.label') }], modelValue: [] },
    });

    expect(screen.getByRole('checkbox', { name: 'Memories' }).hasAttribute('aria-describedby')).toBe(false);
  });

  it('draws its after slot in the row of each option, after its label, with the option', () => {
    renderComponent(BaseCheckboxList, {
      props: { options: ITEMS, modelValue: [] },
      slots: { after: ({ option }: { option: CheckboxOption<ImportItemId> }) => h('span', `${option.value} found`) },
    });

    expect(screen.getAllByRole('listitem').map((row) => row.lastElementChild?.textContent)).toEqual([
      'memories found',
      'commands found',
      'agents found',
    ]);
  });

  it('keeps its options apart from those of another list of the window', async () => {
    const TwoLists = defineComponent(() => () => [
      h(BaseCheckboxList, { options: ITEMS, modelValue: ['memories'] }),
      h(BaseCheckboxList, { options: ITEMS, modelValue: ['agents'] }),
    ]);
    renderComponent(TwoLists);
    const [first, second] = screen.getAllByRole('list');
    if (!first || !second) throw new Error('The lists are missing.');

    await userEvent.click(within(second).getByText('Custom commands'));

    expect(readChecked()).toEqual([true, false, false, false, true, true]);
  });

  it('takes the type of the values of its options for its model, such as the items of an import', () => {
    type ImportListProps = Parameters<typeof BaseCheckboxList<ImportItemId>>[0];

    expectTypeOf<ImportListProps['modelValue']>().toEqualTypeOf<readonly ImportItemId[]>();
    expectTypeOf<NonNullable<ImportListProps['onUpdate:modelValue']>>().parameter(0).toEqualTypeOf<readonly ImportItemId[]>();
  });

  it('has no accessibility violations', async () => {
    const options = ITEMS.map((item) => ({ ...item, disabled: item.value === 'agents' }));
    const { container } = renderComponent(BaseCheckboxList, {
      props: { options, modelValue: ['memories'] },
      slots: { after: () => h('span', '2') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
