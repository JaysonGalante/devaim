import { describe, expect, it } from 'vitest';
import { rawText, text } from '#shared/i18n/text.ts';
import { generateSessionSummary } from '#test-support/generators/session-summary.ts';
import { describeSessionTitle } from './session-history.ts';

describe('describeSessionTitle', () => {
  it.each([
    { label: 'its title, as data', title: 'Scheduled: Monday release', described: rawText('Scheduled: Monday release') },
    { label: 'an untitled session, before its first message', title: '', described: text('settings.history.untitledSession') },
  ])('names a session by $label', ({ title, described }) => {
    expect(describeSessionTitle(generateSessionSummary({ title }))).toEqual(described);
  });
});
