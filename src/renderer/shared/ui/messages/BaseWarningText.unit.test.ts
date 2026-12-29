import { screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { text } from '#shared/i18n/text.ts';
import { listAxeViolations, renderComponent } from '#test-support/render-component.ts';
import BaseWarningText from './BaseWarningText.vue';

describe('BaseWarningText', () => {
  it('says its message in the window language, in the warning box', () => {
    const { container } = renderComponent(
      BaseWarningText,
      { props: { message: text('settings.claudeSubscription.apiKeyOverride', { variable: 'ANTHROPIC_API_KEY' }) } },
      { language: 'fr' },
    );

    expect({
      tag: container.firstElementChild?.tagName,
      classes: container.firstElementChild?.className,
      text: container.textContent,
    }).toEqual({
      tag: 'P',
      classes: 'banner banner-inline',
      text: 'ANTHROPIC_API_KEY est défini\u00a0: Claude Code utilise cette clé au lieu de sa connexion enregistrée.',
    });
  });

  it('is not announced, when it shows or when its text changes: it is no status and no live region', async () => {
    const view = renderComponent(BaseWarningText, { props: { message: 'ANTHROPIC_API_KEY is set' } });

    await view.rerender({ message: 'CLAUDE_CODE_OAUTH_TOKEN is set' });

    const line = view.container.firstElementChild;
    expect({
      statuses: screen.queryAllByRole('status').length,
      alerts: screen.queryAllByRole('alert').length,
      role: line?.getAttribute('role'),
      live: line?.getAttribute('aria-live'),
      text: line?.textContent,
    }).toEqual({ statuses: 0, alerts: 0, role: null, live: null, text: 'CLAUDE_CODE_OAUTH_TOKEN is set' });
  });

  it('has no accessibility violations', async () => {
    const { container } = renderComponent(BaseWarningText, { props: { message: 'ANTHROPIC_API_KEY is set' } });

    expect(await listAxeViolations(container)).toEqual([]);
  });
});
