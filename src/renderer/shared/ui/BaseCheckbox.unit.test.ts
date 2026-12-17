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

  it('reports the new state when the user clicks its label', async () => {
    const onUpdate = vi.fn();
    renderComponent(BaseCheckbox, { props: { ...AUTO_APPROVE, modelValue: false, 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByText('Auto-approve tool permissions'));

    expect(onUpdate).toHaveBeenLastCalledWith(true);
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

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseCheckbox, { props: { ...AUTO_APPROVE, modelValue: false } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
