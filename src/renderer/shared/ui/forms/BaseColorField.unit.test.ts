import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseColorField from './BaseColorField.vue';

const LABEL = text('common.name');

// A field whose model follows it, as in a screen.
function renderField(modelValue: string, props: { hint?: string } = {}, language: 'en' | 'fr' = 'en') {
  const onUpdate = vi.fn((next: string) => view.rerender({ modelValue: next }));
  const view = renderComponent(
    BaseColorField,
    { props: { label: LABEL, modelValue, 'onUpdate:modelValue': onUpdate, ...props } },
    { language },
  );
  return { ...view, onUpdate, listChanges: () => onUpdate.mock.calls.map(([color]) => color) };
}

const findCode = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
const findPicker = () => screen.getByLabelText<HTMLInputElement>('Name, color picker');

describe('BaseColorField', () => {
  it('shows a color as a hex code and in its picker, each with its name, in the window language', () => {
    renderField('rgb(187, 154, 247)', {}, 'fr');

    expect([
      screen.getByRole<HTMLInputElement>('textbox', { name: 'Nom' }).value,
      screen.getByLabelText<HTMLInputElement>('Nom, sélecteur de couleur').value,
    ]).toEqual(['#bb9af7', '#bb9af7']);
  });

  it.each([
    { typed: '#FF0000', color: '#ff0000' },
    { typed: 'ff0000', color: '#ff0000' },
    { typed: ' #ff0000 ', color: '#ff0000' },
    { typed: '#ff000080', color: '#ff000080' },
    { typed: 'rgba(255, 0, 0, 0.5)', color: '#ff000080' },
  ])('takes "$typed" for $color', async ({ typed, color }) => {
    const { listChanges } = renderField('#000000');

    await userEvent.clear(findCode());
    await userEvent.paste(typed);

    expect({ last: listChanges().at(-1), shown: findCode().value }).toEqual({ last: color, shown: typed });
  });

  it('changes the model once the color is complete, while the user types', async () => {
    const { listChanges } = renderField('#000000');

    await userEvent.clear(findCode());
    await userEvent.type(findCode(), '#1a1b26');

    expect(listChanges()).toEqual(['#1a1b26']);
  });

  it('does not change the model for another way to write its color', async () => {
    const { listChanges } = renderField('rgb(17, 34, 51)');

    await userEvent.clear(findCode());
    await userEvent.paste('#112233');

    expect(listChanges()).toEqual([]);
  });

  it.each(['{Tab}', '{Enter}'])('takes three digits for a color with %s only', async (key) => {
    const { listChanges } = renderField('#112233');
    await userEvent.clear(findCode());
    await userEvent.type(findCode(), 'f0a');
    const typing = [...listChanges()];

    await userEvent.keyboard(key);

    expect({ typing, changes: listChanges(), code: findCode().value }).toEqual({ typing: [], changes: ['#ff00aa'], code: '#ff00aa' });
  });

  it.each([
    { from: '#a3be8c26', keys: '{Backspace>9/}', leave: '{Tab}' },
    { from: '#81a1c1', keys: '{Backspace>9/}#1a1b2', leave: '{Tab}' },
    { from: '#81a1c1', keys: '{Backspace>9/}#1a1b', leave: '{Tab}' },
    { from: 'rgba(163, 190, 140, 0.15)', keys: '{Backspace>2/}', leave: '{Escape}' },
    { from: '#81a1c1', keys: '{Backspace>9/}#ff0000', leave: '{Escape}' },
  ])('goes back to $from after $keys, then $leave', async ({ from, keys, leave }) => {
    const { listChanges } = renderField(from);
    const code = findCode().value;
    await userEvent.click(findCode());

    await userEvent.keyboard(`${keys}${leave}`);

    expect({ code: findCode().value, model: listChanges().at(-1) ?? from, isInvalid: findCode().getAttribute('aria-invalid') }).toEqual({
      code,
      model: from,
      isInvalid: null,
    });
  });

  it('goes back to the color that it had the last time the user came', async () => {
    const { listChanges } = renderField('#112233');
    await userEvent.clear(findCode());
    await userEvent.type(findCode(), '#445566{Tab}');

    await userEvent.clear(findCode());
    await userEvent.type(findCode(), '#ff0000{Escape}');

    expect({ code: findCode().value, changes: listChanges() }).toEqual({ code: '#445566', changes: ['#445566', '#ff0000', '#445566'] });
  });

  it('comes back with Escape to the color confirmed with Enter', async () => {
    renderField('#112233');
    await userEvent.clear(findCode());
    await userEvent.type(findCode(), '#f00{Enter}');

    await userEvent.type(findCode(), '{Backspace}{Escape}');

    expect(findCode().value).toBe('#ff0000');
  });

  it('stays as it is while another window is in front', async () => {
    const { listChanges } = renderField('#112233');
    await userEvent.clear(findCode());
    await userEvent.type(findCode(), '#1a1');

    // The page keeps the element that has the focus.
    await fireEvent(findCode(), new FocusEvent('blur'));
    await fireEvent(findCode(), new FocusEvent('focus'));
    const inFront = [findCode().value, [...listChanges()]];
    await userEvent.type(findCode(), 'b26');
    await fireEvent(findCode(), new FocusEvent('blur'));
    await fireEvent(findCode(), new FocusEvent('focus'));
    await userEvent.keyboard('{Escape}');

    expect({ inFront, escaped: findCode().value }).toEqual({ inFront: ['#1a1', []], escaped: '#112233' });
  });

  it('takes the color of another theme as the one to come back to, while it keeps the focus', async () => {
    const view = renderField('#112233');
    await userEvent.clear(findCode());
    await userEvent.type(findCode(), '#1a1b');

    await view.rerender({ modelValue: 'rgba(68, 85, 102, 1)' });
    const shown = findCode().value;
    await userEvent.type(findCode(), '{Backspace}{Escape}');

    expect([shown, findCode().value]).toEqual(['#445566', '#445566']);
  });

  it('waits for a pause to say that the code is no color', async () => {
    renderField('#112233');

    await userEvent.type(findCode(), 'z');

    expect(screen.getByText('Not a color: try #1a1b26').closest('[aria-live]')?.getAttribute('aria-live')).toBe('polite');
  });

  it('says what is no color, and shows the last one again once the user leaves', async () => {
    const { listChanges } = renderField('#112233', { hint: 'Shown as #ffffff' });
    const readDescription = () =>
      (findCode().getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent.trim());

    const before = { isInvalid: findCode().getAttribute('aria-invalid'), description: readDescription() };
    await userEvent.clear(findCode());
    await userEvent.type(findCode(), 'blue');
    const typing = { isInvalid: findCode().getAttribute('aria-invalid'), description: readDescription() };
    await userEvent.tab();

    expect({ before, typing, after: [findCode().value, findCode().getAttribute('aria-invalid')], changes: listChanges() }).toEqual({
      before: { isInvalid: null, description: ['Shown as #ffffff'] },
      typing: { isInvalid: 'true', description: ['Not a color: try #1a1b26'] },
      after: ['#112233', null],
      changes: [],
    });
  });

  it('takes the color of the picker, and keeps the transparency', async () => {
    const { listChanges } = renderField('rgba(158, 206, 106, 0.15)');

    await fireEvent.input(findPicker(), { target: { value: '#ff0000' } });

    expect({ changes: listChanges(), code: findCode().value, picker: findPicker().value }).toEqual({
      changes: ['#ff000026'],
      code: '#ff000026',
      picker: '#ff0000',
    });
  });

  it('comes back with Escape to the color of the picker', async () => {
    renderField('#112233');
    await fireEvent.input(findPicker(), { target: { value: '#445566' } });

    await userEvent.type(findCode(), '{Backspace}{Escape}');

    expect(findCode().value).toBe('#445566');
  });

  it('follows its model', async () => {
    const view = renderField('#112233');

    await view.rerender({ modelValue: '#445566' });

    expect(findCode().value).toBe('#445566');
  });

  it('has no accessibility violations, with an error or not', async () => {
    const { container } = renderField('#112233', { hint: 'Shown as #ffffff' });
    const valid = await listAxeViolations(container);

    await userEvent.type(findCode(), 'zz');

    expect([valid, await listAxeViolations(container)]).toEqual([[], []]);
  });
});
