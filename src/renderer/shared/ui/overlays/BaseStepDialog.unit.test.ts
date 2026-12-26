import { userEvent } from '@testing-library/user-event';
import { fireEvent, screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseButton from '../actions/BaseButton.vue';
import BaseSelect from '../forms/BaseSelect.vue';
import BaseTextInput from '../forms/BaseTextInput.vue';
import BaseStepDialog from './BaseStepDialog.vue';

// As a screen does, the second step shows what the user chose in the header.
async function renderDialog({
  step: firstStep = 1,
  isBusy = false,
  language = 'en',
}: { step?: number; isBusy?: boolean; language?: Language } = {}) {
  const step = ref(firstStep);
  const isOpen = ref(true);
  const reported = { submit: vi.fn(), back: vi.fn(), closed: vi.fn() };
  renderComponent(
    defineComponent(
      () => () =>
        h(
          BaseStepDialog,
          {
            open: isOpen.value,
            'onUpdate:open': (open: boolean) => (isOpen.value = open),
            title: text('common.newProject'),
            step: step.value,
            stepCount: 2,
            keyHints: [{ keys: '↑↓', label: 'Navigate' }],
            isBusy,
            onSubmit: reported.submit,
            onBack: reported.back,
            onClosed: reported.closed,
          },
          {
            default: () => [
              h(BaseTextInput, { modelValue: '', label: 'Name' }),
              h(BaseSelect, { modelValue: '', label: 'Size', options: [] }),
            ],
            footer: () => h(BaseButton, { label: 'Continue', type: 'submit' }),
            ...(step.value === 2 && { heading: () => 'GitHub #101' }),
          },
        ),
    ),
    {},
    { language },
  );
  // A dialog opens once it is drawn.
  await nextTick();
  return { step, isOpen, reported };
}

const listButtons = () =>
  screen
    .getAllByRole<HTMLButtonElement>('button')
    .map((button) => [button.getAttribute('aria-label') ?? button.textContent.trim(), button.disabled]);

describe('BaseStepDialog', () => {
  it.each<{ language: Language; name: string; position: string; close: string }>([
    { language: 'en', name: 'New project', position: 'Step 1 of 2', close: 'Close' },
    { language: 'fr', name: 'Nouveau projet', position: 'Étape 1 sur 2', close: 'Fermer' },
  ])('says its name, its step and its keys, and closes ($language)', async ({ language, name, position, close }) => {
    const { isOpen, reported } = await renderDialog({ language });

    const dialog = screen.getByRole('dialog', { name });

    expect({
      hasPosition: dialog.textContent.includes(position),
      hasKeys: dialog.textContent.includes('↑↓ Navigate'),
      buttons: listButtons(),
    }).toEqual({
      hasPosition: true,
      hasKeys: true,
      buttons: [
        [close, false],
        ['Continue', false],
      ],
    });
    expect(await listAxeViolations(dialog)).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: close }));

    expect({ isOpen: isOpen.value, closed: reported.closed.mock.calls.length }).toEqual({ isOpen: false, closed: 1 });
  });

  it('goes back from the second step, and keeps its name under what the user chose', async () => {
    const { step, reported } = await renderDialog();
    step.value = 2;
    await nextTick();

    await userEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(reported.back).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'New project' }).textContent).toContain('GitHub #101');
    expect(screen.getByRole('heading', { name: 'New project' }).className).toBe('visually-hidden');
  });

  it.each([
    { from: 'the button that has the focus', step: 2, target: 'Continue', keys: {}, backs: 1 },
    { from: 'a field, which it edits', step: 2, target: 'Name', keys: {}, backs: 0 },
    { from: 'a list, where it means nothing', step: 2, target: 'Size', keys: {}, backs: 0 },
    { from: 'the first step', step: 1, target: 'Continue', keys: {}, backs: 0 },
    { from: 'a shortcut', step: 2, target: 'Continue', keys: { ctrlKey: true }, backs: 0 },
    { from: 'a dialog that is busy', step: 2, isBusy: true, target: 'Continue', keys: {}, backs: 0 },
  ])('goes back $backs times for Backspace from $from', async ({ step, isBusy = false, target, keys, backs }) => {
    const { reported } = await renderDialog({ step, isBusy });
    const element = target === 'Continue' ? screen.getByRole('button', { name: target }) : screen.getByLabelText(target);

    await fireEvent.keyDown(element, { key: 'Backspace', ...keys });

    expect(reported.back).toHaveBeenCalledTimes(backs);
  });

  it('changes the step once for a key held down, and leaves the field of the other step alone', async () => {
    const { step, reported } = await renderDialog({ step: 2 });
    const field = screen.getByRole('textbox', { name: 'Name' });
    const press = (target: Element, init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };

    // The key that opened the dialog may still be down.
    const opening = press(field, { key: 'Enter', repeat: true });
    const back = press(screen.getByRole('button', { name: 'Continue' }), { key: 'Backspace' });
    step.value = 1;
    await nextTick();
    const held = press(field, { key: 'Backspace', repeat: true });
    const again = [press(field, { key: 'Backspace' }), press(field, { key: 'Backspace', repeat: true })];
    const enter = [press(field, { key: 'Enter' }), press(field, { key: 'Enter', repeat: true })];
    const other = [press(field, { key: 'a' }), press(field, { key: 'a', repeat: true })];

    expect({ opening, back, held, again, enter, other, backs: reported.back.mock.calls.length }).toEqual({
      opening: true,
      back: true,
      held: true,
      again: [false, false],
      enter: [false, true],
      other: [false, false],
      backs: 1,
    });
  });

  it('reports the form it is', async () => {
    const { reported } = await renderDialog();

    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(reported.submit).toHaveBeenCalledTimes(1);
  });

  it('neither closes nor goes back while it is busy', async () => {
    await renderDialog({ step: 2, isBusy: true });

    const escape = new Event('cancel', { cancelable: true });
    screen.getByRole('dialog').dispatchEvent(escape);

    expect({
      buttons: listButtons(),
      isEscapeHeld: escape.defaultPrevented,
      isContentOutOfReach: screen.getByRole('textbox', { name: 'Name' }).closest('[inert]') !== null,
    }).toEqual({
      isContentOutOfReach: true,
      buttons: [
        ['Back', true],
        ['Close', true],
        ['Continue', false],
      ],
      isEscapeHeld: true,
    });
  });
});
