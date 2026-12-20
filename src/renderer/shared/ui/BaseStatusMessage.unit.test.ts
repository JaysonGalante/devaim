import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseStatusMessage from './BaseStatusMessage.vue';

describe('BaseStatusMessage', () => {
  it('says its message as a status, in the window language', () => {
    renderComponent(BaseStatusMessage, { props: { message: text('settings.memories.deleted') } }, { language: 'fr' });

    expect(screen.getByRole('status').textContent).toBe('La mémoire a été supprimée.');
  });

  it('stays in the page, empty, while there is no message, so the next one is announced', async () => {
    const view = renderComponent(BaseStatusMessage, { props: { message: null } });
    const status = screen.getByRole('status');
    const textBefore = status.textContent;

    await view.rerender({ message: text('settings.memories.deleted') });

    expect({ textBefore, textAfter: status.textContent, isSameStatus: screen.getByRole('status') === status }).toEqual({
      textBefore: '',
      textAfter: 'The memory was deleted.',
      isSameStatus: true,
    });
  });

  it.each<{ isSmall: boolean; isStrong: boolean; isVisuallyHidden: boolean; classes: string }>([
    { isSmall: false, isStrong: false, isVisuallyHidden: false, classes: 'muted' },
    { isSmall: true, isStrong: false, isVisuallyHidden: false, classes: 'field-hint' },
    { isSmall: false, isStrong: true, isVisuallyHidden: false, classes: 'status-strong' },
    { isSmall: false, isStrong: false, isVisuallyHidden: true, classes: 'visually-hidden' },
    { isSmall: true, isStrong: false, isVisuallyHidden: true, classes: 'visually-hidden' },
    { isSmall: false, isStrong: true, isVisuallyHidden: true, classes: 'visually-hidden' },
    { isSmall: true, isStrong: true, isVisuallyHidden: false, classes: 'field-hint' },
  ])(
    'is muted, small as a field hint when small is $isSmall, strong when strong is $isStrong, or kept for screen readers only when visually hidden is $isVisuallyHidden',
    ({ isSmall, isStrong, isVisuallyHidden, classes }) => {
      renderComponent(BaseStatusMessage, { props: { message: text('settings.memories.deleted'), isSmall, isStrong, isVisuallyHidden } });

      expect(screen.getByRole('status').className).toBe(classes);
    },
  );

  it.each<{ isSmall: boolean; isStrong: boolean; isVisuallyHidden: boolean; classes: string }>([
    { isSmall: false, isStrong: false, isVisuallyHidden: false, classes: 'muted form-error' },
    { isSmall: true, isStrong: false, isVisuallyHidden: false, classes: 'field-hint form-error' },
    { isSmall: false, isStrong: true, isVisuallyHidden: false, classes: 'status-strong form-error' },
    { isSmall: false, isStrong: false, isVisuallyHidden: true, classes: 'visually-hidden form-error' },
  ])(
    'takes the color of errors for an error, and stays a status, when small is $isSmall, strong is $isStrong and visually hidden is $isVisuallyHidden',
    ({ isSmall, isStrong, isVisuallyHidden, classes }) => {
      renderComponent(BaseStatusMessage, {
        props: {
          message: text('errors.updates.incompleteDownload', { name: 'devaim.deb' }),
          isSmall,
          isStrong,
          isVisuallyHidden,
          isError: true,
        },
      });

      expect({ classes: screen.getByRole('status').className, alerts: screen.queryAllByRole('alert').length }).toEqual({
        classes,
        alerts: 0,
      });
    },
  );

  it('leaves the color of errors when the error is over, keeping its element', async () => {
    const view = renderComponent(BaseStatusMessage, { props: { message: text('settings.about.checking'), isStrong: true, isError: true } });
    const status = screen.getByRole('status');

    await view.rerender({ message: text('settings.about.upToDate'), isStrong: true, isError: false });

    expect({ classes: status.className, isSameStatus: screen.getByRole('status') === status }).toEqual({
      classes: 'status-strong',
      isSameStatus: true,
    });
  });

  it('writes the same message again in its element at each new announcement, so a screen reader says it again', async () => {
    const view = renderComponent(BaseStatusMessage, { props: { message: text('settings.memories.saved'), announcement: 1 } });
    const status = screen.getByRole('status');
    const first = status.firstChild;

    await view.rerender({ message: text('settings.memories.saved'), announcement: 1 });
    const kept = status.firstChild;
    await view.rerender({ message: text('settings.memories.saved'), announcement: 2 });

    expect({
      isKeptWithoutAnnouncement: kept === first,
      isWrittenAgain: status.firstChild !== kept,
      text: status.textContent,
      isSameStatus: screen.getByRole('status') === status,
    }).toEqual({ isKeptWithoutAnnouncement: true, isWrittenAgain: true, text: 'Saved.', isSameStatus: true });
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseStatusMessage, { props: { message: text('settings.memories.deleted') } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
