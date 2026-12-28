import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseRadioList from './BaseRadioList.vue';
import type { RadioListGroup } from './fields.ts';

const GROUPS: RadioListGroup<string>[] = [
  { id: 'auto', options: [{ value: 'auto', label: 'Auto' }] },
  {
    id: 'dark',
    label: text('settings.appearance.dark'),
    options: [
      { value: 'nord', label: 'Nord' },
      { value: 'dracula', label: 'Dracula' },
    ],
  },
];
const LIST = { label: text('settings.appearance.theme'), groups: GROUPS };

const listRadios = (within_ = screen.getByRole('radiogroup')) => within(within_).getAllByRole<HTMLInputElement>('radio');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BaseRadioList', () => {
  it('shows its options in groups, in the window language, with the option of its model checked', () => {
    renderComponent(BaseRadioList, { props: { ...LIST, modelValue: 'nord' } }, { language: 'fr' });

    const list = screen.getByRole('radiogroup', { name: 'Thème' });

    expect({
      all: listRadios(list).map(({ value, checked }) => [value, checked]),
      dark: listRadios(screen.getByRole('group', { name: 'Sombre' })).map(({ value }) => value),
      groups: within(list).getAllByRole('group').length,
    }).toEqual({
      all: [
        ['auto', false],
        ['nord', true],
        ['dracula', false],
      ],
      dark: ['nord', 'dracula'],
      groups: 1,
    });
  });

  it('chooses with a click, and with the arrow keys, from one group to the next', async () => {
    const onUpdate = vi.fn();
    const view = renderComponent(BaseRadioList, { props: { ...LIST, modelValue: 'dracula', 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByRole('radio', { name: 'Auto' }));
    await view.rerender({ modelValue: 'auto' });
    await userEvent.keyboard('{ArrowDown}');

    expect(onUpdate.mock.calls).toEqual([['auto'], ['nord']]);
  });

  it('is one stop of the Tab key, on the option chosen', async () => {
    renderComponent(BaseRadioList, { props: { ...LIST, modelValue: 'nord' } });

    await userEvent.tab();
    const first = document.activeElement;
    await userEvent.tab();

    expect([first, document.activeElement]).toEqual([screen.getByRole('radio', { name: 'Nord' }), document.body]);
  });

  it('draws the end of each line, which adds to the name of the option', () => {
    renderComponent(BaseRadioList, {
      props: { ...LIST, modelValue: 'nord' },
      slots: { after: ({ value }: { value: string }) => (value === 'nord' ? h('span', 'Modified') : []) },
    });

    expect([screen.queryByRole('radio', { name: 'Nord Modified' }), screen.queryByRole('radio', { name: 'Dracula' })]).not.toContain(null);
  });

  it('shows no option checked when the one chosen is not among them', () => {
    renderComponent(BaseRadioList, { props: { ...LIST, modelValue: 'filtered-out' } });

    expect(listRadios().filter(({ checked }) => checked)).toEqual([]);
  });

  it('opens on the option chosen, starts at its first match while a search is on, then goes back', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
    const view = renderComponent(BaseRadioList, { props: { ...LIST, modelValue: 'nord' } });
    const list = screen.getByRole('radiogroup');

    const opened = list.scrollTop;
    await view.rerender({ groups: [...GROUPS], isFiltered: true });
    const searching = list.scrollTop;
    await view.rerender({ groups: GROUPS, isFiltered: false });
    const searched = list.scrollTop;
    list.scrollTop = 30;
    await view.rerender({ modelValue: 'dracula' });

    expect({ opened, searching, searched, onceChosen: list.scrollTop }).toEqual({
      opened: 400,
      searching: 0,
      searched: 400,
      onceChosen: 30,
    });
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseRadioList, { props: { ...LIST, modelValue: 'nord' } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
