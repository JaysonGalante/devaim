import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseSwitch from './BaseSwitch.vue';

const FREE_MODELS = { label: text('settings.providers.freeModels'), hint: text('settings.providers.freeModelsHint') };

describe('BaseSwitch', () => {
  it('is a switch named by its label alone and described by its hint, in the window language', () => {
    renderComponent(BaseSwitch, { props: { ...FREE_MODELS, modelValue: false } }, { language: 'fr' });

    const freeModels = screen.getByRole<HTMLInputElement>('switch', {
      name: "Modèles gratuits d'OpenCode",
      description: /^Ils apparaissent dans chaque liste de modèles/,
    });

    expect(freeModels.checked).toBe(false);
  });

  it.each([
    { from: false, to: true },
    { from: true, to: false },
  ])('turns from $from to $to when the user presses it', async ({ from, to }) => {
    const onUpdate = vi.fn();
    renderComponent(BaseSwitch, { props: { ...FREE_MODELS, modelValue: from, 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByRole('switch', { name: 'OpenCode free models' }));

    expect(onUpdate).toHaveBeenLastCalledWith(to);
  });

  it('turns when the user clicks its label or its hint, as the whole card is its label', async () => {
    const onUpdate = vi.fn();
    renderComponent(BaseSwitch, { props: { ...FREE_MODELS, modelValue: false, 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByText(/^They appear in every model list/));

    expect(onUpdate).toHaveBeenLastCalledWith(true);
  });

  it('cannot be pressed when disabled', async () => {
    const onUpdate = vi.fn();
    renderComponent(BaseSwitch, { props: { ...FREE_MODELS, modelValue: false, disabled: true, 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByRole('switch', { name: 'OpenCode free models' }));

    expect(onUpdate).not.toHaveBeenCalled();
  });

  it.each([
    { isWarning: false, classes: 'card switch-row' },
    { isWarning: true, classes: 'card switch-row banner-inline' },
  ])('draws its card, as the warning box when warning is $isWarning', ({ isWarning, classes }) => {
    renderComponent(BaseSwitch, { props: { ...FREE_MODELS, modelValue: true, isWarning } });

    expect(screen.getByRole('switch', { name: 'OpenCode free models' }).parentElement?.className).toBe(classes);
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseSwitch, { props: { ...FREE_MODELS, modelValue: true } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
