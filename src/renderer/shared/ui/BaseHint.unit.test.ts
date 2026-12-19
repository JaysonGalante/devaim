import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseHint from './BaseHint.vue';

describe('BaseHint', () => {
  it('says its message in the window language, in a small line', () => {
    const { container } = renderComponent(
      BaseHint,
      { props: { message: text('settings.about.checked', { time: 'hier' }) } },
      { language: 'fr' },
    );

    expect({
      tag: container.firstElementChild?.tagName,
      classes: container.firstElementChild?.className,
      text: container.textContent,
    }).toEqual({
      tag: 'P',
      classes: 'field-hint',
      text: 'Vérifié hier',
    });
  });

  it('is not announced when its text changes: it is no live region', async () => {
    const view = renderComponent(BaseHint, { props: { message: text('settings.about.checked', { time: 'yesterday' }) } });

    await view.rerender({ message: text('settings.about.checked', { time: 'just now' }) });

    const line = view.container.firstElementChild;
    expect({
      statuses: screen.queryAllByRole('status').length,
      alerts: screen.queryAllByRole('alert').length,
      role: line?.getAttribute('role'),
      live: line?.getAttribute('aria-live'),
    }).toEqual({ statuses: 0, alerts: 0, role: null, live: null });
  });

  it('stays in the page, empty, while there is no message', async () => {
    const view = renderComponent(BaseHint, { props: { message: null } });
    const line = view.container.firstElementChild;
    const textBefore = line?.textContent;

    await view.rerender({ message: text('settings.about.checked', { time: 'just now' }) });

    expect({ textBefore, textAfter: line?.textContent, isSameLine: view.container.firstElementChild === line }).toEqual({
      textBefore: '',
      textAfter: 'Checked just now',
      isSameLine: true,
    });
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseHint, { props: { message: text('settings.about.checked', { time: 'just now' }) } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
