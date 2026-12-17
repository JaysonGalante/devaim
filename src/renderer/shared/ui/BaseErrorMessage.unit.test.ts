import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseErrorMessage from './BaseErrorMessage.vue';

describe('BaseErrorMessage', () => {
  it.each<{ label: string; error: unknown; expected: string }>([
    {
      label: 'a user-facing error in the window language',
      error: new UserFacingError('settings.memories.deleted'),
      expected: 'La mémoire a été supprimée.',
    },
    { label: 'the message of an unexpected error', error: new Error('Disk full'), expected: 'Disk full' },
    { label: 'a text, such as a validation message', error: text('settings.memories.deleted'), expected: 'La mémoire a été supprimée.' },
  ])('says $label as an alert', ({ error, expected }) => {
    renderComponent(BaseErrorMessage, { props: { error } }, { language: 'fr' });

    expect(screen.getByRole('alert').textContent).toBe(expected);
  });

  it.each([null, undefined])('is hidden while the error is %s, and stays in the page to announce the next one', async (error) => {
    const view = renderComponent(BaseErrorMessage, { props: { error } });
    const alert = screen.getByRole('alert', { hidden: true });
    const wasHidden = alert.hidden;

    await view.rerender({ error: new Error('Disk full') });

    expect({ wasHidden, text: alert.textContent, isSameAlert: screen.getByRole('alert') === alert }).toEqual({
      wasHidden: true,
      text: 'Disk full',
      isSameAlert: true,
    });
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseErrorMessage, { props: { error: new Error('Disk full') } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
