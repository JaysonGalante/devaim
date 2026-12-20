import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import ProviderSwitch from './ProviderSwitch.vue';

describe('ProviderSwitch', () => {
  it.each([
    { modelValue: true, checked: true },
    { modelValue: false, checked: false },
  ])('is a switch named Use and the provider, in the window language, checked $checked', ({ modelValue, checked }) => {
    renderComponent(ProviderSwitch, { props: { provider: 'Ollama', isSaving: false, modelValue } }, { language: 'fr' });

    expect(screen.getByRole<HTMLInputElement>('switch', { name: 'Utiliser le fournisseur Ollama' }).checked).toBe(checked);
  });

  it('reports the value the user turns it to', async () => {
    const onUpdate = vi.fn();
    renderComponent(ProviderSwitch, { props: { provider: 'Ollama', isSaving: false, modelValue: true, 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByRole('switch', { name: 'Use Ollama' }));

    expect(onUpdate).toHaveBeenLastCalledWith(false);
  });

  it('cannot be pressed while its change is saved', async () => {
    const onUpdate = vi.fn();
    renderComponent(ProviderSwitch, { props: { provider: 'Ollama', isSaving: true, modelValue: false, 'onUpdate:modelValue': onUpdate } });

    await userEvent.click(screen.getByRole('switch', { name: 'Use Ollama' }));

    expect({
      disabled: screen.getByRole<HTMLInputElement>('switch', { name: 'Use Ollama' }).disabled,
      updates: onUpdate.mock.calls,
    }).toEqual({
      disabled: true,
      updates: [],
    });
  });

  it('takes the focus back once its save ends, saved or not', async () => {
    const view = renderComponent(ProviderSwitch, { props: { provider: 'Ollama', isSaving: true, modelValue: false } });

    await view.rerender({ isSaving: false, modelValue: true });
    await nextTick();

    expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Use Ollama' }));
  });

  it('leaves the focus where it is when nothing it saved ends, such as when the settings change elsewhere', async () => {
    const view = renderComponent(ProviderSwitch, { props: { provider: 'Ollama', isSaving: false, modelValue: true } });

    await view.rerender({ isSaving: false, modelValue: false });
    await nextTick();

    expect(document.activeElement).toBe(document.body);
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(ProviderSwitch, { props: { provider: 'Ollama', isSaving: false, modelValue: true } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
