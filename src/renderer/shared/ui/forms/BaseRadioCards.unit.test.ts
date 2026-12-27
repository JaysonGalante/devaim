import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, ref, shallowRef } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseRadioCards from './BaseRadioCards.vue';
import type { RadioCard, RadioCardsHandle } from './fields.ts';

type Type = 'bug' | 'dri' | 'feature';
const CARDS: ReadonlyArray<RadioCard<Type>> = [
  { value: 'bug', label: text('domain.projectTypes.bug.label'), description: 'Find the root cause', badge: 'Suggested' },
  { value: 'dri', label: text('domain.projectTypes.dri.label'), description: 'Lead a project', disabled: true },
  { value: 'feature', label: text('domain.projectTypes.feature.label'), description: 'Build a feature' },
];

function renderCards({ chosen = null, disabled = false }: { chosen?: Type | null; disabled?: boolean } = {}) {
  const value = ref<Type | null>(chosen);
  const handle = shallowRef<RadioCardsHandle | null>(null);
  const view = renderComponent(
    defineComponent(
      () => () =>
        h(
          BaseRadioCards<Type>,
          {
            ref: (instance) => (handle.value = instance as RadioCardsHandle | null),
            legend: 'Kind of project',
            hint: 'Suggested from the label bug.',
            options: CARDS,
            modelValue: value.value,
            'onUpdate:modelValue': (next: Type | null) => (value.value = next),
            disabled,
          },
          { marker: ({ value: marked }: { value: Type }) => h('i', { 'data-marker': marked }) },
        ),
    ),
  );
  return { value, handle, view };
}

const findCard = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
const listChecked = () => screen.getAllByRole<HTMLInputElement>('radio').map(({ checked }) => checked);

describe('BaseRadioCards', () => {
  it('describes a card whose value has spaces, such as an answer to the agent', () => {
    renderComponent(BaseRadioCards, {
      props: {
        modelValue: null,
        legend: 'Which count?',
        options: [{ value: 'Keep the old one', label: 'Keep the old one', description: 'No change' }],
      },
    });

    expect(screen.getByRole('radio', { name: 'Keep the old one', description: 'No change' })).toBeDefined();
  });

  it('names each card by its label, and describes it by its badge and its description', async () => {
    const { view } = renderCards();

    expect(screen.getByRole('group', { name: 'Kind of project', description: 'Suggested from the label bug.' })).toBeDefined();
    expect(screen.getByRole('radio', { name: 'Bug investigation', description: 'Suggested Find the root cause' })).toBeDefined();
    expect(screen.getByRole('radio', { name: 'Feature implementation', description: 'Build a feature' })).toBeDefined();
    expect(findCard('DRI project').disabled).toBe(true);
    expect([...view.container.querySelectorAll('[data-marker]')].map((marker) => marker.getAttribute('data-marker'))).toEqual([
      'bug',
      'dri',
      'feature',
    ]);
    expect(listChecked()).toEqual([false, false, false]);
    expect(await listAxeViolations(view.container)).toEqual([]);
  });

  it('chooses the card clicked', async () => {
    const { value } = renderCards({ chosen: 'bug' });

    await userEvent.click(screen.getByText('Build a feature'));

    expect({ value: value.value, checked: listChecked() }).toEqual({ value: 'feature', checked: [false, false, true] });
  });

  it('chooses a card by its number while the focus is in the cards, and moves the focus to it', async () => {
    const { value } = renderCards({ chosen: 'bug' });
    findCard('Bug investigation').focus();

    await userEvent.keyboard('3');

    expect({ value: value.value, focused: document.activeElement }).toEqual({
      value: 'feature',
      focused: findCard('Feature implementation'),
    });
  });

  it('chooses a card by the place of its number on a French keyboard, where the key gives another sign', async () => {
    const { value } = renderCards({ chosen: 'bug' });

    await fireEvent.keyDown(findCard('Bug investigation'), { key: '"', code: 'Digit3' });

    expect(value.value).toBe('feature');
  });

  it.each([
    { reason: 'a sign over the number, with Shift', keys: { key: '#', code: 'Digit3', shiftKey: true } },
    { reason: 'a card that cannot be chosen', keys: { key: '2' } },
    { reason: 'no card', keys: { key: '4' } },
    { reason: 'a shortcut of the window', keys: { key: '3', ctrlKey: true } },
    { reason: 'a shortcut of the window on macOS', keys: { key: '3', metaKey: true } },
    { reason: 'a letter of another keyboard', keys: { key: '3', altKey: true } },
  ])('keeps the choice when the number is the one of $reason', async ({ keys }) => {
    const { value } = renderCards({ chosen: 'bug' });
    findCard('Bug investigation').focus();

    await fireEvent.keyDown(findCard('Bug investigation'), keys);

    expect(value.value).toBe('bug');
  });

  it.each([
    { reason: 'the card chosen', chosen: 'feature' as const, expected: 'Feature implementation' },
    { reason: 'the first card when none is chosen', chosen: null, expected: 'Bug investigation' },
  ])('gives the focus to $reason, and chooses nothing', ({ chosen, expected }) => {
    const { value, handle } = renderCards({ chosen });

    handle.value?.focus();

    expect({ focused: document.activeElement, value: value.value }).toEqual({ focused: findCard(expected), value: chosen });
  });

  it('turns the whole group off', () => {
    renderCards({ disabled: true });

    expect(screen.getByRole<HTMLFieldSetElement>('group').disabled).toBe(true);
  });
});
