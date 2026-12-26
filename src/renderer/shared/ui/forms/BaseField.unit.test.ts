import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { UserFacingError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseField from './BaseField.vue';
import BaseSelect from './BaseSelect.vue';
import BaseTextarea from './BaseTextarea.vue';
import BaseTextInput from './BaseTextInput.vue';

const HINT = text('projects.newProject.branchHint', { base: 'main', folder: '~/worktrees' });
const ERROR = text('errors.projects.baseBranch', { branch: 'main' });

describe('BaseField', () => {
  it('names its control by its label and describes it by its hint, in the window language', () => {
    renderBranchField({ error: null }, 'fr');

    expect(
      screen.getByRole('textbox', { name: 'Branche', description: 'Créée depuis origin/main, dans un worktree sous ~/worktrees.' }),
    ).toBeDefined();
  });

  it.each([
    { isLabelMuted: undefined, expected: 'field-label' },
    { isLabelMuted: true, expected: 'field-label is-muted' },
  ])('draws its label as $expected', ({ isLabelMuted, expected }) => {
    renderComponent(BaseField, { props: { label: text('common.name'), isLabelMuted }, slots: { default: '' } });

    expect(screen.getByText('Name').className).toBe(expected);
  });

  it('says the error as an alert, describes the control by the error then the hint, and marks it invalid', () => {
    renderBranchField({ error: ERROR });

    const input = screen.getByRole('textbox', {
      name: 'Branch',
      description: 'Pick a branch other than main. Created from origin/main, in a worktree under ~/worktrees.',
    });

    expect({ alert: screen.getByRole('alert').textContent, invalid: input.getAttribute('aria-invalid') }).toEqual({
      alert: 'Pick a branch other than main.',
      invalid: 'true',
    });
  });

  it('no longer marks the control invalid, nor describes it by the error, once the error is gone', async () => {
    const view = renderBranchField({ error: ERROR });

    await view.rerender({ error: null });

    const input = screen.getByRole('textbox', {
      name: 'Branch',
      description: 'Created from origin/main, in a worktree under ~/worktrees.',
    });
    expect({ invalid: input.getAttribute('aria-invalid'), alert: screen.queryByRole('alert') }).toEqual({ invalid: null, alert: null });
  });

  it.each<{ control: string; render: () => ReturnType<typeof h>; role: 'textbox' | 'combobox' }>([
    { control: 'BaseTextInput', render: () => h(BaseTextInput, { modelValue: '' }), role: 'textbox' },
    { control: 'BaseTextarea', render: () => h(BaseTextarea, { modelValue: '' }), role: 'textbox' },
    {
      control: 'BaseSelect',
      render: () => h(BaseSelect, { modelValue: 'main', options: [{ value: 'main', label: 'main' }] }),
      role: 'combobox',
    },
  ])('ties a $control to its label, its error and its hint', ({ render, role }) => {
    const Field = defineComponent(
      () => () => h(BaseField, { label: text('projects.newProject.branch'), hint: HINT, error: ERROR }, { default: render }),
    );
    renderComponent(Field);

    const control = screen.getByRole(role, {
      name: 'Branch',
      description: 'Pick a branch other than main. Created from origin/main, in a worktree under ~/worktrees.',
    });

    expect(control.getAttribute('aria-invalid')).toBe('true');
  });

  it('says a thrown error in the user words', () => {
    renderBranchField({ error: new UserFacingError('errors.projects.baseBranch', { branch: 'dev' }) }, 'fr');

    expect(screen.getByRole('textbox', { name: 'Branche', description: /^Choisissez une autre branche que dev\./ })).toBeDefined();
  });

  it('keeps a polite error in the page, empty, and says it without interrupting, for a value checked as the user types', async () => {
    const view = renderBranchField({ error: null, isErrorPolite: true });
    const politeRegion = screen.getByRole('textbox', { name: 'Branch' }).parentElement?.querySelector('[aria-live="polite"]');
    const textBefore = politeRegion?.textContent;

    await view.rerender({ error: ERROR, isErrorPolite: true });

    expect({
      textBefore,
      textAfter: politeRegion?.textContent,
      alert: screen.queryByRole('alert'),
      described: screen
        .getByRole('textbox', { name: 'Branch', description: /^Pick a branch other than main\./ })
        .getAttribute('aria-invalid'),
    }).toEqual({ textBefore: '', textAfter: 'Pick a branch other than main.', alert: null, described: 'true' });
  });

  it('has no accessibility violations, with an error', async () => {
    const { container } = renderBranchField({ error: ERROR });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});

function renderBranchField(props: { error: unknown; isErrorPolite?: boolean }, language: Language = 'en') {
  const BranchField = defineComponent({
    props: { error: { type: null, required: true }, isErrorPolite: Boolean },
    setup(fieldProps) {
      const branch = ref('');
      return () =>
        h(
          BaseField,
          { label: text('projects.newProject.branch'), hint: HINT, error: fieldProps.error, isErrorPolite: fieldProps.isErrorPolite },
          {
            default: () => h(BaseTextInput, { modelValue: branch.value, 'onUpdate:modelValue': (value: string) => (branch.value = value) }),
          },
        );
    },
  });
  return renderComponent(BranchField, { props }, { language });
}
