import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseButton from '../actions/BaseButton.vue';
import BaseDialog from './BaseDialog.vue';
import type { DialogSize } from './overlays.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BaseDialog', () => {
  it('draws nothing while closed', () => {
    renderDialog();

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens as a modal dialog over the page, named by its title, with its content and its footer, in the window language', async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    renderDialog({ language: 'fr' });

    await userEvent.click(screen.getByRole('button', { name: 'Move' }));

    const dialog = screen.getByRole('dialog', { name: 'Déplacer le projet' });
    expect({
      isModal: showModal.mock.contexts.includes(dialog),
      parent: dialog.parentElement?.tagName,
      title: within(dialog).getByRole('heading', { level: 2 }).textContent,
      content: within(dialog).getByText(/^The project moves/).id,
      buttons: within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent),
    }).toEqual({
      isModal: true,
      parent: 'BODY',
      title: 'Déplacer le projet',
      content: 'move-summary',
      buttons: ['Annuler', 'Déplacer le projet'],
    });
  });

  it('is described by the elements whose ids it lists', async () => {
    renderDialog({ describedBy: ['move-summary'] });

    await userEvent.click(screen.getByRole('button', { name: 'Move' }));

    expect(screen.getByRole('dialog', { description: 'The project moves to another repository.' })).toBeDefined();
  });

  it('gives the focus back to the button that opened it when the screen closes it, then reports closed', async () => {
    const { closed, opener } = renderDialog();
    let focusedWhenClosed: Element | null = null;
    closed.mockImplementation(() => (focusedWhenClosed = document.activeElement));
    await userEvent.click(opener());

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect({
      dialog: screen.queryByRole('dialog'),
      focused: document.activeElement,
      focusedWhenClosed,
      closed: closed.mock.calls.length,
    }).toEqual({
      dialog: null,
      focused: opener(),
      focusedWhenClosed: opener(),
      closed: 1,
    });
  });

  it('closes on Escape, as the browser does, and its model follows', async () => {
    const { isOpen, closed, opener } = renderDialog();
    await userEvent.click(opener());
    const dialog = screen.getByRole<HTMLDialogElement>('dialog');
    screen.getByRole('textbox', { name: 'Branch' }).focus();

    const closedBy = dialog.getAttribute('closedby');
    const isHeld = !dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    dialog.close();
    await nextTick();

    expect({
      closedBy,
      isHeld,
      isOpen: isOpen.value,
      dialog: screen.queryByRole('dialog'),
      focused: document.activeElement,
      closed: closed.mock.calls.length,
    }).toEqual({
      closedBy: null,
      isHeld: false,
      isOpen: false,
      dialog: null,
      focused: opener(),
      closed: 1,
    });
  });

  it('follows Escape when the browser reports the close later, as Chromium does', async () => {
    const fireCloseEvents = holdCloseEvents();
    const { isOpen, closed, opener } = renderDialog();
    await userEvent.click(opener());
    const dialog = screen.getByRole<HTMLDialogElement>('dialog');
    screen.getByRole('textbox', { name: 'Branch' }).focus();

    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    dialog.close();
    const isOpenBeforeEvent = isOpen.value;
    fireCloseEvents();
    await nextTick();

    expect({
      isOpenBeforeEvent,
      isOpen: isOpen.value,
      dialog: screen.queryByRole('dialog'),
      focused: document.activeElement,
      closed: closed.mock.calls.length,
    }).toEqual({
      isOpenBeforeEvent: true,
      isOpen: false,
      dialog: null,
      focused: opener(),
      closed: 1,
    });
  });

  it('closes when the screen closes it, though the browser reports the close later, and opens again at once', async () => {
    const fireCloseEvents = holdCloseEvents();
    const { isOpen, closed, opener } = renderDialog();
    await userEvent.click(opener());
    screen.getByRole('textbox', { name: 'Branch' }).focus();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const focusedOnClose = document.activeElement;

    await userEvent.click(opener());
    fireCloseEvents();
    await nextTick();

    expect({
      focusedOnClose,
      closed: closed.mock.calls.length,
      isOpen: isOpen.value,
      dialogs: screen.getAllByRole('dialog').length,
    }).toEqual({
      focusedOnClose: opener(),
      closed: 1,
      isOpen: true,
      dialogs: 1,
    });
  });

  it('stays open on Escape while busy, its content marked busy', async () => {
    const { opener } = renderDialog({ isBusy: true });
    await userEvent.click(opener());
    const dialog = screen.getByRole('dialog');

    const isHeld = !dialog.dispatchEvent(new Event('cancel', { cancelable: true }));

    expect({
      isHeld,
      closedBy: dialog.getAttribute('closedby'),
      busy: dialog.querySelector('[aria-busy="true"]')?.contains(screen.getByRole('heading')),
    }).toEqual({ isHeld: true, closedBy: 'none', busy: true });
  });

  it('follows the browser when the dialog closes while busy all the same', async () => {
    const { isOpen, closed, opener } = renderDialog({ isBusy: true });
    await userEvent.click(opener());
    screen.getByRole('textbox', { name: 'Branch' }).focus();

    screen.getByRole<HTMLDialogElement>('dialog').close();
    await nextTick();

    expect({ isOpen: isOpen.value, closed: closed.mock.calls.length, focused: document.activeElement }).toEqual({
      isOpen: false,
      closed: 1,
      focused: opener(),
    });
  });

  it('makes its content a form, which reports submit and stays on the page', async () => {
    const { submit, opener } = renderDialog({ isForm: true });
    const submits: Event[] = [];
    const listening = new AbortController();
    document.addEventListener('submit', (event) => submits.push(event), { signal: listening.signal });
    await userEvent.click(opener());

    await userEvent.click(screen.getByRole('button', { name: 'Move project' }));
    listening.abort();

    expect({ reported: submit.mock.calls.length, isPageKept: submits.map((event) => event.defaultPrevented) }).toEqual({
      reported: 1,
      isPageKept: [true],
    });
  });

  it('has no form of its own without isForm: it reports no submit, and leaves a form inside it its own', async () => {
    const { submit, opener } = renderDialog({ hasInnerForm: true });
    await userEvent.click(opener());
    const innerSubmit = new Event('submit', { bubbles: true, cancelable: true });

    screen.getByRole('form', { name: 'API key' }).dispatchEvent(innerSubmit);

    expect({
      forms: screen.getByRole('dialog').querySelectorAll('form').length,
      reported: submit.mock.calls.length,
      isPrevented: innerSubmit.defaultPrevented,
    }).toEqual({
      forms: 1,
      reported: 0,
      isPrevented: false,
    });
  });

  it('starts its content afresh each time it opens', async () => {
    const { opener } = renderDialog({ isForm: true });
    await userEvent.click(opener());
    await userEvent.type(screen.getByRole('textbox', { name: 'Branch' }), 'feature/move');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await userEvent.click(opener());

    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Branch' }).value).toBe('');
  });

  it('gives the focus to the copy of its opener that the screen drew again, found by its data-focus-key', async () => {
    const { isOpen, opener, redrawOpener } = renderDialog();
    await userEvent.click(opener());
    screen.getByRole('textbox', { name: 'Branch' }).focus();
    const firstOpener = opener();
    redrawOpener();
    await nextTick();

    isOpen.value = false;
    await nextTick();

    expect({ isRedrawn: opener() !== firstOpener, focused: document.activeElement }).toEqual({ isRedrawn: true, focused: opener() });
  });

  it('closes, and gives the focus back, when the screen removes it while open', async () => {
    const { isShown, closed, opener } = renderDialog();
    await userEvent.click(opener());
    const dialog = screen.getByRole<HTMLDialogElement>('dialog');
    screen.getByRole('textbox', { name: 'Branch' }).focus();

    isShown.value = false;
    await nextTick();

    expect({
      isOpen: dialog.open,
      isInPage: dialog.isConnected,
      focused: document.activeElement,
      closed: closed.mock.calls.length,
    }).toEqual({
      isOpen: false,
      isInPage: false,
      focused: opener(),
      closed: 1,
    });
  });

  it('stays open when a dialog drawn before it reports its close late', async () => {
    const { isOpen, opener } = renderDialog();
    await userEvent.click(opener());
    const earlierDialog = screen.getByRole('dialog');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(opener());

    earlierDialog.dispatchEvent(new Event('close'));
    await nextTick();

    expect({ isOpen: isOpen.value, dialog: screen.queryAllByRole('dialog').length }).toEqual({ isOpen: true, dialog: 1 });
  });

  it.each<DialogSize>(['wide', 'narrow', 'picture'])('has no accessibility violations, %s', async (size) => {
    const { opener } = renderDialog({ size, isForm: true, describedBy: ['move-summary'] });
    await userEvent.click(opener());

    expect(await listAxeViolations(document.body)).toEqual([]);
  });
});

// Chromium fires close after close() returns, where happy-dom fires it at once: the returned function fires the held events.
function holdCloseEvents(): () => void {
  const closedDialogs: HTMLDialogElement[] = [];
  vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    closedDialogs.push(this);
  });
  return () => {
    for (const dialog of closedDialogs.splice(0)) dialog.dispatchEvent(new Event('close'));
  };
}

function renderDialog({
  language = 'en',
  hasInnerForm = false,
  ...props
}: { language?: Language; hasInnerForm?: boolean; size?: DialogSize; describedBy?: string[]; isForm?: boolean; isBusy?: boolean } = {}) {
  const isOpen = ref(false);
  const isShown = ref(true);
  const openerVersion = ref(0);
  const submit = vi.fn();
  const closed = vi.fn();
  const Host = defineComponent(() => () => [
    h(
      'button',
      { key: openerVersion.value, type: 'button', 'data-focus-key': 'move-project', onClick: () => (isOpen.value = true) },
      'Move',
    ),
    isShown.value
      ? h(
          BaseDialog,
          {
            title: text('projects.moveProject.title'),
            open: isOpen.value,
            'onUpdate:open': (value: boolean) => (isOpen.value = value),
            onSubmit: submit,
            onClosed: closed,
            ...props,
          },
          {
            default: () => {
              const field = h('label', ['Branch', h('input', { type: 'text' })]);
              return [
                h('p', { id: 'move-summary' }, 'The project moves to another repository.'),
                hasInnerForm ? h('form', { 'aria-label': 'API key' }, field) : field,
              ];
            },
            footer: () => [
              h(BaseButton, { label: text('common.cancel'), variant: 'quiet', size: 'regular', onClick: () => (isOpen.value = false) }),
              h(BaseButton, { label: text('projects.moveProject.submit'), variant: 'primary', size: 'regular', type: 'submit' }),
            ],
          },
        )
      : null,
  ]);
  renderComponent(Host, {}, { language });
  return {
    isOpen,
    isShown,
    submit,
    closed,
    opener: () => screen.getByRole('button', { name: 'Move' }),
    redrawOpener: () => (openerVersion.value += 1),
  };
}
