import { screen } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref, useTemplateRef } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseButton from './BaseButton.vue';
import type { ButtonHandle } from './buttons.ts';

describe('BaseButton', () => {
  it('is a button named by its label, in the window language', () => {
    renderComponent(BaseButton, { props: { label: text('common.cancel') } }, { language: 'fr' });

    expect(screen.getByRole('button', { name: 'Annuler' })).toBeDefined();
  });

  it('reports a click', async () => {
    const onClick = vi.fn();
    renderComponent(BaseButton, { props: { label: text('common.save'), onClick } });

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onClick).toHaveBeenCalledOnce();
  });

  it('keeps its focus and says it is unavailable while busy, and ignores clicks', async () => {
    const onClick = vi.fn();
    renderComponent(BaseButton, { props: { label: text('common.save'), isBusy: true, onClick } });
    const button = screen.getByRole('button', { name: 'Save' });

    await userEvent.tab();
    await userEvent.click(button);

    expect({ isFocused: document.activeElement === button, ariaDisabled: button.getAttribute('aria-disabled') }).toEqual({
      isFocused: true,
      ariaDisabled: 'true',
    });
    expect(onClick).not.toHaveBeenCalled();
  });

  it.each<{ way: string; press: () => Promise<void> }>([
    { way: 'a click', press: () => userEvent.click(screen.getByRole('button', { name: 'Save' })) },
    { way: 'Space on the button', press: () => userEvent.type(screen.getByRole('button', { name: 'Save' }), ' ') },
    { way: 'Enter in a field', press: () => userEvent.type(screen.getByRole('textbox'), '{Enter}') },
  ])('does not submit its form while busy, on $way', async ({ press }) => {
    const onSubmit = vi.fn((event: Event) => {
      event.preventDefault();
    });
    const BusyForm = defineComponent(
      () => () =>
        h('form', { onSubmit }, [
          h('input', { type: 'text' }),
          h(BaseButton, { label: text('common.save'), type: 'submit', isBusy: true }),
        ]),
    );
    renderComponent(BusyForm);

    await press();

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('reports clicks again, and is no longer unavailable, once not busy', async () => {
    const onClick = vi.fn();
    const view = renderComponent(BaseButton, { props: { label: text('common.save'), isBusy: true, onClick } });

    await view.rerender({ label: text('common.save'), isBusy: false, onClick });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect({
      clicks: onClick.mock.calls.length,
      ariaDisabled: screen.getByRole('button', { name: 'Save' }).getAttribute('aria-disabled'),
    }).toEqual({
      clicks: 1,
      ariaDisabled: null,
    });
  });

  it('cannot be pressed when disabled', async () => {
    const onClick = vi.fn();
    renderComponent(BaseButton, { props: { label: text('common.save'), onClick }, attrs: { disabled: true } });

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onClick).not.toHaveBeenCalled();
  });

  it('draws its before slot before its label, and its after slot after it', () => {
    renderComponent(BaseButton, { props: { label: text('common.save') }, slots: { before: '<i>icon</i>', after: '<i>arrow</i>' } });

    expect(screen.getByRole('button').textContent).toBe('iconSavearrow');
  });

  it('takes a longer name and a tooltip, in the window language', () => {
    renderComponent(
      BaseButton,
      {
        props: {
          label: text('common.cancel'),
          ariaLabel: text('settings.localModels.cancelDownload', { name: 'llama3' }),
          title: text('common.cancel'),
        },
      },
      { language: 'fr' },
    );

    const button = screen.getByRole('button', { name: /^Annuler.+llama3/ });

    expect(button.title).toBe('Annuler');
  });

  it.each<{ variant: 'default' | 'primary' | 'quiet' | 'danger-quiet'; size: 'small' | 'regular'; classes: string }>([
    { variant: 'default', size: 'small', classes: 'button button-small' },
    { variant: 'primary', size: 'regular', classes: 'button button-primary' },
    { variant: 'quiet', size: 'small', classes: 'button button-quiet button-small' },
    { variant: 'danger-quiet', size: 'regular', classes: 'button button-danger-quiet' },
  ])('draws the $variant variant in the $size size with the shared button styles', ({ variant, size, classes }) => {
    renderComponent(BaseButton, { props: { label: text('common.save'), variant, size } });

    expect(screen.getByRole('button', { name: 'Save' }).className).toBe(classes);
  });

  it('passes on whether the page may scroll to it as it takes the focus', () => {
    const button = ref<ButtonHandle | null>(null);
    renderComponent(defineComponent(() => () => h(BaseButton, { ref: button, label: text('common.cancel') })));
    const focus = vi.spyOn(screen.getByRole('button'), 'focus');

    button.value?.focus({ preventScroll: true });
    button.value?.focus();

    expect(focus.mock.calls).toEqual([[{ preventScroll: true }], [undefined]]);
  });

  it('takes the focus when a screen gives it through its template ref', async () => {
    const Screen = defineComponent(() => {
      const cancel = useTemplateRef<ButtonHandle>('cancel');
      return () => [
        h(BaseButton, { ref: 'cancel', label: text('common.cancel') }),
        h('button', { type: 'button', onClick: () => cancel.value?.focus() }, 'Focus'),
      ];
    });
    renderComponent(Screen);

    await userEvent.click(screen.getByRole('button', { name: 'Focus' }));

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('has no accessibility violations, busy or not', async () => {
    const Buttons = defineComponent(() => () => [
      h(BaseButton, { label: text('common.save'), variant: 'primary' }),
      h(BaseButton, { label: text('common.cancel'), isBusy: true }),
    ]);
    const { container } = renderComponent(Buttons);

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
