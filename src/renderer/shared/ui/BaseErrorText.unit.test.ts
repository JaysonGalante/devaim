import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseErrorText from './BaseErrorText.vue';

describe('BaseErrorText', () => {
  it('says its message in the window language, in the color of errors', () => {
    const { container } = renderComponent(
      BaseErrorText,
      { props: { message: text('settings.skills.lastCheckFailed', { message: 'HTTP 404' }) } },
      { language: 'fr' },
    );

    expect({
      tag: container.firstElementChild?.tagName,
      classes: container.firstElementChild?.className,
      text: container.textContent,
    }).toEqual({
      tag: 'P',
      classes: 'form-error',
      text: 'La dernière vérification a échoué\u00a0: HTTP 404',
    });
  });

  it('is not announced, when it shows or when its text changes: it is no alert and no live region', async () => {
    const view = renderComponent(BaseErrorText, { props: { message: 'HTTP 404' } });

    await view.rerender({ message: 'HTTP 502' });

    const line = view.container.firstElementChild;
    expect({
      alerts: screen.queryAllByRole('alert').length,
      statuses: screen.queryAllByRole('status').length,
      role: line?.getAttribute('role'),
      live: line?.getAttribute('aria-live'),
      text: line?.textContent,
    }).toEqual({ alerts: 0, statuses: 0, role: null, live: null, text: 'HTTP 502' });
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseErrorText, { props: { message: 'HTTP 404' } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
