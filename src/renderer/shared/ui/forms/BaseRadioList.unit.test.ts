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

  it.each([
    { place: 'in sight', top: 50, scrollTop: 30 },
    { place: 'cut by the bottom', top: 190, scrollTop: 50 },
    { place: 'cut by the top', top: -10, scrollTop: 20 },
    { place: 'under the bottom', top: 240, scrollTop: 400 },
    { place: 'over the top', top: -90, scrollTop: 400 },
  ])('shows the whole line of an option chosen $place, and moves no more than it needs', async ({ top, scrollTop }) => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'radiogroup' ? new DOMRect(0, 0, 100, 200) : new DOMRect(0, top, 100, 30);
    });
    const view = renderComponent(BaseRadioList, { props: { ...LIST, modelValue: 'nord', isFiltered: true } });
    const list = screen.getByRole('radiogroup');
    list.scrollTop = 30;

    await view.rerender({ modelValue: 'dracula' });

    expect(list.scrollTop).toBe(scrollTop);
  });

  it('goes to an option that comes, then is chosen, such as a theme that the user has just made', async () => {
    const isNew = (element: HTMLElement) => element.textContent.includes('Mine');
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return isNew(this) ? 700 : 300;
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'radiogroup') return new DOMRect(0, 0, 100, 200);
      return new DOMRect(0, isNew(this) ? 500 : 100, 100, 30);
    });
    const view = renderComponent(BaseRadioList, { props: { ...LIST, modelValue: 'nord' } });

    await view.rerender({ groups: [...GROUPS, { id: 'mine', options: [{ value: 'mine', label: 'Mine' }] }] });
    const onceThere = screen.getByRole('radiogroup').scrollTop;
    await view.rerender({ modelValue: 'mine' });

    expect([onceThere, screen.getByRole('radiogroup').scrollTop]).toEqual([200, 600]);
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseRadioList, { props: { ...LIST, modelValue: 'nord' } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
