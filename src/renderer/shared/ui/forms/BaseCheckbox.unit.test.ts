import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseCheckbox from './BaseCheckbox.vue';

const AUTO_APPROVE = { label: text('scheduling.taskDialog.autoApprove'), hint: text('scheduling.taskDialog.autoApproveHint') };

describe('BaseCheckbox', () => {
  it('is a checkbox named by its label and described by its hint, in the window language', () => {
    renderComponent(BaseCheckbox, { props: { ...AUTO_APPROVE, modelValue: true } }, { language: 'fr' });

    const checkbox = screen.getByRole<HTMLInputElement>('checkbox', {
      name: 'Approuver automatiquement les permissions des outils',
      description: /^Une exécution planifiée ne peut pas vous demander votre avis\./,
    });

    expect(checkbox.checked).toBe(true);
  });

  it('reports a click on its label and keeps the model state until the caller accepts it', async () => {
    const onUpdate = vi.fn();
    renderComponent(BaseCheckbox, { props: { ...AUTO_APPROVE, modelValue: false, 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByText('Auto-approve tool permissions'));

    expect(onUpdate).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Auto-approve tool permissions' }).checked).toBe(false);
  });

  it('is described by nothing when it has no hint', () => {
    renderComponent(BaseCheckbox, { props: { label: text('scheduling.taskDialog.autoApprove'), modelValue: false } });

    expect(screen.getByRole('checkbox', { name: 'Auto-approve tool permissions' }).hasAttribute('aria-describedby')).toBe(false);
  });

  it('cannot be checked when disabled', async () => {
    const onUpdate = vi.fn();
    renderComponent(BaseCheckbox, { props: { ...AUTO_APPROVE, modelValue: false, disabled: true, 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByRole('checkbox', { name: 'Auto-approve tool permissions' }));

    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('can keep a disabled checkbox in the tab order without accepting clicks or Space', async () => {
    const onUpdate = vi.fn();
    renderComponent(BaseCheckbox, {
      props: { ...AUTO_APPROVE, modelValue: false, disabled: true, keepFocusWhenDisabled: true, 'onUpdate:modelValue': onUpdate },
    });
    const checkbox = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Auto-approve tool permissions' });

    await userEvent.tab();
    await userEvent.keyboard(' ');
    await userEvent.click(screen.getByText('Auto-approve tool permissions'));

    expect(document.activeElement).toBe(checkbox);
    expect(checkbox.getAttribute('aria-disabled')).toBe('true');
    expect(checkbox.checked).toBe(false);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseCheckbox, { props: { ...AUTO_APPROVE, modelValue: false } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
