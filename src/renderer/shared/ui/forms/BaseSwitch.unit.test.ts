import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, useTemplateRef } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseInlineField from './BaseInlineField.vue';
import BaseSwitch from './BaseSwitch.vue';
import type { SwitchHandle } from './fields.ts';

const FREE_MODELS = { label: text('settings.providers.freeModels'), hint: text('settings.providers.freeModelsHint') };
const USE_OLLAMA = { label: text('settings.providers.useProvider', { provider: 'Ollama' }), isAlone: true };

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

  describe('alone', () => {
    it('is the switch alone, named by its label, which does not show, in the window language', () => {
      const { container } = renderComponent(BaseSwitch, { props: { ...USE_OLLAMA, modelValue: true } }, { language: 'fr' });

      const ollama = screen.getByRole<HTMLInputElement>('switch', { name: 'Utiliser le fournisseur Ollama' });

      expect({ checked: ollama.checked, drawn: container.innerHTML }).toEqual({
        checked: true,
        drawn: '<input class="switch" type="checkbox" role="switch" aria-label="Utiliser le fournisseur Ollama">',
      });
    });

    it.each([
      { from: false, to: true },
      { from: true, to: false },
    ])('turns from $from to $to when the user presses it', async ({ from, to }) => {
      const onUpdate = vi.fn();
      renderComponent(BaseSwitch, { props: { ...USE_OLLAMA, modelValue: from, 'onUpdate:modelValue': onUpdate } });

      await userEvent.click(screen.getByRole('switch', { name: 'Use Ollama' }));

      expect(onUpdate).toHaveBeenLastCalledWith(to);
    });

    it('takes its name from the inline field that holds it, whose label turns it', async () => {
      const onUpdate = vi.fn();
      const { container } = renderComponent(BaseInlineField, {
        props: { label: 'Auto mode' },
        slots: { default: () => h(BaseSwitch, { label: 'Auto mode', isAlone: true, modelValue: false, 'onUpdate:modelValue': onUpdate }) },
      });

      await userEvent.click(screen.getByText('Auto mode'));

      expect({
        isNamed: screen.getByRole('switch', { name: 'Auto mode' }).hasAttribute('aria-label'),
        isLabelled: container.querySelector('label')?.htmlFor === screen.getByRole('switch').id,
        updates: onUpdate.mock.calls,
        violations: await listAxeViolations(container),
      }).toEqual({ isNamed: false, isLabelled: true, updates: [[true]], violations: [] });
    });

    it('cannot be pressed when disabled', async () => {
      const onUpdate = vi.fn();
      renderComponent(BaseSwitch, { props: { ...USE_OLLAMA, modelValue: false, disabled: true, 'onUpdate:modelValue': onUpdate } });

      await userEvent.click(screen.getByRole('switch', { name: 'Use Ollama' }));

      expect(onUpdate).not.toHaveBeenCalled();
    });

    it('has no accessibility violations', async () => {
      const { container } = renderComponent(BaseSwitch, { props: { ...USE_OLLAMA, modelValue: false } });

      expect(await listAxeViolations(container)).toEqual([]);
    });
  });

  describe('listed', () => {
    const GITHUB = { label: 'GitHub CLI', hint: 'Issues and pull requests', isListed: true };

    it('is a line of a list instead of a card, after what the before slot draws, and its text still turns it', async () => {
      const onUpdate = vi.fn();
      renderComponent(BaseSwitch, {
        props: { ...GITHUB, modelValue: false, 'onUpdate:modelValue': onUpdate },
        slots: { before: () => h('span', 'CLI') },
      });
      const github = screen.getByRole('switch', { name: 'GitHub CLI', description: 'Issues and pull requests' });

      await userEvent.click(screen.getByText('Issues and pull requests'));

      expect({
        line: github.parentElement?.className,
        texts: [...(github.parentElement?.children ?? [])].map((part) => part.textContent),
        updates: onUpdate.mock.calls,
      }).toEqual({ line: 'connector', texts: ['CLI', 'GitHub CLIIssues and pull requests', ''], updates: [[true]] });
    });

    it('has no accessibility violations', async () => {
      const { container } = renderComponent(BaseSwitch, { props: { ...GITHUB, modelValue: true } });

      expect(await listAxeViolations(container)).toEqual([]);
    });
  });

  it.each([
    { variant: 'in its card', props: FREE_MODELS, name: 'OpenCode free models' },
    { variant: 'alone', props: USE_OLLAMA, name: 'Use Ollama' },
  ])('takes the focus when a screen gives it through its template ref, $variant', async ({ props, name }) => {
    const Screen = defineComponent(() => {
      const toggle = useTemplateRef<SwitchHandle>('toggle');
      return () => [
        h(BaseSwitch, { ref: 'toggle', ...props, modelValue: false }),
        h('button', { type: 'button', onClick: () => toggle.value?.focus() }, 'Focus'),
      ];
    });
    renderComponent(Screen);

    await userEvent.click(screen.getByRole('button', { name: 'Focus' }));

    expect(document.activeElement).toBe(screen.getByRole('switch', { name }));
  });
});
