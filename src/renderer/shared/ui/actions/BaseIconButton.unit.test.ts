import { screen } from '@testing-library/vue';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseIconButton from './BaseIconButton.vue';
import type { ButtonHandle } from './buttons.ts';

describe('BaseIconButton', () => {
  it('is a button named by its label, which also shows as its tooltip, in the window language', () => {
    renderComponent(BaseIconButton, { props: { icon: 'bell', label: text('common.notifications') } }, { language: 'fr' });

    const button = screen.getByRole('button', { name: 'Notifications' });

    expect({ ariaLabel: button.getAttribute('aria-label'), title: button.title }).toEqual({
      ariaLabel: 'Notifications',
      title: 'Notifications',
    });
  });

  it('reports a click', async () => {
    const onClick = vi.fn();
    renderComponent(BaseIconButton, { props: { icon: 'plus', label: text('common.newProject'), onClick } });

    await userEvent.click(screen.getByRole('button', { name: 'New project' }));

    expect(onClick).toHaveBeenCalledOnce();
  });

  it.each([
    { props: {}, expected: 'icon-button' },
    { props: { variant: 'primary', size: 'small' } as const, expected: 'icon-button icon-button-primary icon-button-small' },
    { props: { variant: 'danger' } as const, expected: 'icon-button icon-button-danger' },
  ])('takes the style of its variant and its size: $expected', ({ props, expected }) => {
    renderComponent(BaseIconButton, { props: { icon: 'plus', label: text('common.newProject'), ...props } });

    expect(screen.getByRole('button').className).toBe(expected);
  });

  it('keeps its focus and says it is unavailable while busy, ignores clicks then, and takes them again after', async () => {
    const props = { icon: 'close', label: text('common.delete'), onClick: vi.fn() } as const;
    const view = renderComponent(BaseIconButton, { props: { ...props, isBusy: true } });
    const button = screen.getByRole('button', { name: 'Delete' });
    const read = () => ({
      clicks: props.onClick.mock.calls.length,
      isFocused: document.activeElement === button,
      isUnavailable: button.getAttribute('aria-disabled'),
    });

    await userEvent.tab();
    await userEvent.click(button);
    const whileBusy = read();
    await view.rerender({ ...props, isBusy: false });
    await userEvent.click(button);

    expect({ whileBusy, after: read() }).toEqual({
      whileBusy: { clicks: 0, isFocused: true, isUnavailable: 'true' },
      after: { clicks: 1, isFocused: true, isUnavailable: null },
    });
  });

  it('says that it opens what is on screen, for the eyes and for screen readers', async () => {
    const props = { icon: 'bell', label: text('common.settings') } as const;
    const view = renderComponent(BaseIconButton, { props: { ...props, isCurrent: true } });
    const button = screen.getByRole('button', { name: 'Settings' });
    const read = () => ({ current: button.getAttribute('aria-current'), look: button.className });

    const onScreen = read();
    await view.rerender({ ...props, isCurrent: false });

    expect({ onScreen, elsewhere: read() }).toEqual({
      onScreen: { current: 'page', look: 'icon-button is-selected' },
      elsewhere: { current: null, look: 'icon-button' },
    });
  });

  it.each([
    { count: 12, shown: '12' },
    { count: 0, shown: '' },
    { count: undefined, shown: '' },
  ])('shows a count of $count on its corner as "$shown", for the eyes only', ({ count, shown }) => {
    renderComponent(BaseIconButton, { props: { icon: 'home', label: text('common.settings'), count } });

    const button = screen.getByRole('button', { name: 'Settings' });

    expect(button.textContent).toBe(shown);
    expect(button.querySelector('.corner-count')?.getAttribute('aria-hidden') ?? null).toBe(shown === '' ? null : 'true');
  });

  it('passes the attributes of a popup button, such as aria-expanded, to the button', () => {
    renderComponent(BaseIconButton, {
      props: { icon: 'bell', label: text('common.notifications') },
      attrs: { 'aria-haspopup': 'dialog', 'aria-expanded': 'false' },
    });

    expect(screen.getByRole('button', { name: 'Notifications', expanded: false }).getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('takes the focus when its screen asks', () => {
    const handle = ref<ButtonHandle | null>(null);
    renderComponent(defineComponent(() => () => h(BaseIconButton, { ref: handle, icon: 'plus', label: text('common.newProject') })));

    handle.value?.focus();

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'New project' }));
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseIconButton, { props: { icon: 'more', label: text('common.settings') } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
