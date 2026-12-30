import { describe, expect, it } from 'vitest';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type RelativeTimeStyle, formatDuration, formatElapsedTime, formatRelativeTime } from './relative-time.ts';

const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

describe('formatRelativeTime', () => {
  it.each([
    { offsetMs: -2 * HOUR_MS, english: '2 hours ago', french: 'il y a 2 heures' },
    { offsetMs: -3 * DAY_MS, english: '3 days ago', french: 'il y a 3 jours' },
    { offsetMs: -DAY_MS, english: 'yesterday', french: 'hier' },
    { offsetMs: 5 * MINUTE_MS, english: 'in 5 minutes', french: 'dans 5 minutes' },
    { offsetMs: -100 * MINUTE_MS, english: '2 hours ago', french: 'il y a 2 heures' },
    { offsetMs: -30 * SECOND_MS, english: 'just now', french: "à l'instant" },
    { offsetMs: 500, english: 'just now', french: "à l'instant" },
    { offsetMs: 30 * SECOND_MS, english: 'in less than a minute', french: "dans moins d'une minute" },
  ])('says $english, or $french, for a date $offsetMs ms from now', ({ offsetMs, english, french }) => {
    const isoDate = new Date(NOW + offsetMs).toISOString();

    const texts = { english: drawIn('en', isoDate), french: drawIn('fr', isoDate) };

    expect(texts).toEqual({ english, french });
  });

  it.each([
    { offsetMs: -2 * MINUTE_MS, english: '2 min. ago', french: 'il y a 2\u00a0min' },
    { offsetMs: -3 * HOUR_MS, english: '3 hr. ago', french: 'il y a 3\u00a0h' },
    { offsetMs: -DAY_MS, english: 'yesterday', french: 'hier' },
    { offsetMs: -30 * SECOND_MS, english: 'just now', french: "à l'instant" },
  ])('says $english, or $french, in the short style', ({ offsetMs, english, french }) => {
    const isoDate = new Date(NOW + offsetMs).toISOString();

    const texts = { english: drawIn('en', isoDate, 'short'), french: drawIn('fr', isoDate, 'short') };

    expect(texts).toEqual({ english, french });
  });

  it('counts from the time of the clock when no time is given', () => {
    const isoDate = new Date(Date.now() - 2 * HOUR_MS).toISOString();

    expect(createTextRenderer('en')(formatRelativeTime(isoDate, 'en'))).toBe('2 hours ago');
  });
});

describe('formatDuration', () => {
  it.each([
    { elapsedMs: MINUTE_MS, english: '1 min', french: '1\u00a0min' },
    { elapsedMs: 59.9 * MINUTE_MS, english: '59 min', french: '59\u00a0min' },
    { elapsedMs: 119 * MINUTE_MS, english: '1 hr', french: '1\u202fh' },
    { elapsedMs: 3 * DAY_MS, english: '3 days', french: '3\u202fj' },
  ])('says $english, or $french, once $elapsedMs ms have gone by', ({ elapsedMs, english, french }) => {
    const isoDate = new Date(NOW - elapsedMs).toISOString();

    const texts = (['en', 'fr'] as const).map((language) => {
      const duration = formatDuration(isoDate, language, NOW);
      return duration && createTextRenderer(language)(duration);
    });

    expect(texts).toEqual([english, french]);
  });

  it.each([MINUTE_MS - 1, 0, -MINUTE_MS])('says nothing under a minute, nor of a date ahead of the clock: %s ms', (elapsedMs) => {
    expect(formatDuration(new Date(NOW - elapsedMs).toISOString(), 'en', NOW)).toBeNull();
  });
});

function drawIn(language: Language, isoDate: string, style?: RelativeTimeStyle): string {
  return createTextRenderer(language)(formatRelativeTime(isoDate, language, NOW, style));
}

describe('formatElapsedTime', () => {
  it.each([
    { elapsedMs: 900, english: '0 sec', french: '0 s' },
    { elapsedMs: 12 * SECOND_MS, english: '12 sec', french: '12 s' },
    { elapsedMs: 72 * SECOND_MS, english: '1 min 12 sec', french: '1 min 12 s' },
    { elapsedMs: 2 * HOUR_MS + 5 * MINUTE_MS + 40 * SECOND_MS, english: '2 hr 5 min', french: '2 h 5 min' },
  ])('says $english, or $french, for $elapsedMs ms', ({ elapsedMs, english, french }) => {
    const [inEnglish, inFrench] = (['en', 'fr'] as const).map((language) =>
      createTextRenderer(language)(formatElapsedTime(elapsedMs, language)).replaceAll(/[\u00a0\u202f]/g, ' '),
    );

    expect({ inEnglish, inFrench }).toEqual({ inEnglish: english, inFrench: french });
  });
});
