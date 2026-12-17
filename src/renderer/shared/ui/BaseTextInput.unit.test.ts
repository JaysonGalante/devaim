import { userEvent } from '@testing-library/user-event';
import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseField from './BaseField.vue';
import BaseTextInput from './BaseTextInput.vue';

describe('BaseTextInput', () => {
  it('reports what the user types', async () => {
    const onUpdate = vi.fn();
    renderComponent(BaseTextInput, {
      props: { modelValue: '', 'onUpdate:modelValue': onUpdate, label: text('projects.newProject.branch') },
    });

    await userEvent.type(screen.getByRole('textbox', { name: 'Branch' }), 'main');

    expect(onUpdate).toHaveBeenLastCalledWith('main');
  });

  it('shows the value of its model', () => {
    renderComponent(BaseTextInput, { props: { modelValue: 'feature/login', label: text('projects.newProject.branch') } });

    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Branch' }).value).toBe('feature/login');
  });

  it('is named by its own label when alone, as a search field, with its placeholder in the window language', () => {
    renderComponent(
      BaseTextInput,
      { props: { modelValue: '', type: 'search', label: text('settings.history.search'), placeholder: text('settings.history.search') } },
      { language: 'fr' },
    );

    expect(screen.getByRole('searchbox', { name: 'Rechercher une session' }).getAttribute('placeholder')).toBe('Rechercher une session');
  });

  it('takes its name from its field rather than its own label', () => {
    const Field = defineComponent(
      () => () =>
        h(
          BaseField,
          { label: text('projects.newProject.branch') },
          { default: () => h(BaseTextInput, { modelValue: '', label: text('settings.history.search') }) },
        ),
    );

    renderComponent(Field);

    expect(screen.getByRole('textbox', { name: 'Branch' }).hasAttribute('aria-label')).toBe(false);
  });

  it('keeps the id and the description that tie it to its field, whatever attributes it gets, and adds its own description', () => {
    const Field = defineComponent(() => () => [
      h(
        BaseField,
        { label: text('projects.newProject.branch'), hint: text('projects.newProject.branchHint', { base: 'main', folder: '~' }) },
        {
          default: () => h(BaseTextInput, { modelValue: '', id: 'mine', 'aria-describedby': 'other', describedBy: 'turned-off-warning' }),
        },
      ),
      h('p', { id: 'turned-off-warning' }, 'This model is turned off.'),
    ]);

    renderComponent(Field);

    expect(
      screen.getByRole('textbox', {
        name: 'Branch',
        description: 'Created from origin/main, in a worktree under ~. This model is turned off.',
      }),
    ).toBeDefined();
  });

  it.each([
    { isNarrow: false, classes: 'input' },
    { isNarrow: true, classes: 'input input-narrow' },
  ])('draws the shared input styles, narrow: $isNarrow', ({ isNarrow, classes }) => {
    renderComponent(BaseTextInput, { props: { modelValue: '', label: text('projects.newProject.branch'), isNarrow } });

    expect(screen.getByRole('textbox', { name: 'Branch' }).className).toBe(classes);
  });

  it('passes its other attributes to the input', () => {
    renderComponent(BaseTextInput, {
      props: { modelValue: '', label: text('projects.newProject.branch') },
      attrs: { autocomplete: 'off', spellcheck: 'false', required: true },
    });

    const input = screen.getByRole('textbox', { name: 'Branch' });

    expect([input.getAttribute('autocomplete'), input.getAttribute('spellcheck'), input.hasAttribute('required')]).toEqual([
      'off',
      'false',
      true,
    ]);
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseTextInput, {
      props: { modelValue: '', type: 'search', label: text('settings.history.search') },
    });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
