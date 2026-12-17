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

  it.each<{ isVisuallyHidden: boolean; classes: string }>([
    { isVisuallyHidden: false, classes: 'muted' },
    { isVisuallyHidden: true, classes: 'visually-hidden' },
  ])('is muted, or kept for screen readers only when visually hidden is $isVisuallyHidden', ({ isVisuallyHidden, classes }) => {
    renderComponent(BaseStatusMessage, { props: { message: text('settings.memories.deleted'), isVisuallyHidden } });

    expect(screen.getByRole('status').className).toBe(classes);
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseStatusMessage, { props: { message: text('settings.memories.deleted') } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
