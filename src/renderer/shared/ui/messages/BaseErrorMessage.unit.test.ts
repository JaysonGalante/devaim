import { screen } from '@testing-library/vue';
import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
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

  describe('that an action of the user causes', () => {
    it('comes into view each time there is a new one, but not as it goes', async () => {
      const textsScrolledTo: string[] = [];
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement) {
        textsScrolledTo.push(this.hidden ? 'nothing' : this.textContent);
      });
      const view = renderComponent(BaseErrorMessage, { props: { error: null, isScrolledTo: true } });

      for (const error of [new Error('Disk full'), new Error('No access'), null, new Error('Disk full')])
        await view.rerender({ error, isScrolledTo: true });

      expect({ textsScrolledTo, options: scrollIntoView.mock.lastCall }).toEqual({
        textsScrolledTo: ['Disk full', 'No access', 'Disk full'],
        options: [{ block: 'nearest' }],
      });
    });

    it('comes into view, drawn afresh, at each new announcement, even with the same error', async () => {
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
      const error = new Error('Disk full');
      const view = renderComponent(BaseErrorMessage, { props: { error: null, isScrolledTo: true } });
      const alerts: HTMLElement[] = [];

      for (const announcement of [1, 2]) {
        await view.rerender({ error, isScrolledTo: true, announcement });
        alerts.push(screen.getByRole('alert'));
      }

      expect({ isDrawnAfresh: alerts[0] !== alerts[1], scrolledTo: scrollIntoView.mock.contexts }).toEqual({
        isDrawnAfresh: true,
        scrolledTo: alerts,
      });
    });

    it('stays where it is when it was already there as its screen is drawn', async () => {
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);

      renderComponent(BaseErrorMessage, { props: { error: new Error('Disk full'), isScrolledTo: true, announcement: 1 } });
      await nextTick();

      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('stays where it is otherwise, such as for a read that devaim makes by itself', async () => {
      const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
      const view = renderComponent(BaseErrorMessage, { props: { error: new Error('Disk full') } });

      await view.rerender({ error: new Error('No access') });

      expect(scrollIntoView).not.toHaveBeenCalled();
    });
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseErrorMessage, { props: { error: new Error('Disk full') } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
