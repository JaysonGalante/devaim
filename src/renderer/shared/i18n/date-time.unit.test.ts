import { describe, expect, it } from 'vitest';
import { formatDateTime } from './date-time.ts';

describe('formatDateTime', () => {
  it.each([
    { language: 'en', written: 'Mon 21 Dec, 09:05' },
    { language: 'fr', written: 'lun. 21 d\u00e9c., 09:05' },
  ] as const)('writes the day and the time of a date in the language of the window: $written', ({ language, written }) => {
    expect(formatDateTime('2026-12-21T09:05', language)).toBe(written);
  });
});
