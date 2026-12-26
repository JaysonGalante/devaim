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
  ])('takes the style of its variant and its size: $expected', ({ props, expected }) => {
    renderComponent(BaseIconButton, { props: { icon: 'plus', label: text('common.newProject'), ...props } });

    expect(screen.getByRole('button').className).toBe(expected);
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
