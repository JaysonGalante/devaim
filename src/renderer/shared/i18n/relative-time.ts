import type { Language } from '#shared/i18n/languages.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';

const RELATIVE_TIME_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];
// A date this little ahead of now is the clock of another machine, not the future.
const CLOCK_SKEW_SECONDS = 1;
const relativeTimeFormats = new Map<Language, Intl.RelativeTimeFormat>();

// How far a date is from now, in the language: "2 hours ago", "in 3 days", in whole minutes, hours or days. Under a
// minute, "just now", or "in less than a minute" for a date ahead of the clock. Pass now to draw several dates from
// the same moment.
export function formatRelativeTime(isoDate: string, language: Language, now = Date.now()): Text {
  const seconds = (new Date(isoDate).getTime() - now) / 1000;
  for (const [unit, unitSeconds] of RELATIVE_TIME_UNITS) {
    if (Math.abs(seconds) >= unitSeconds) return rawText(findRelativeTimeFormat(language).format(Math.round(seconds / unitSeconds), unit));
  }
  return seconds >= CLOCK_SKEW_SECONDS ? text('shared.format.lessThanMinute') : text('shared.format.justNow');
}

function findRelativeTimeFormat(language: Language): Intl.RelativeTimeFormat {
  const known = relativeTimeFormats.get(language);
  if (known) return known;
  const relativeTimeFormat = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  relativeTimeFormats.set(language, relativeTimeFormat);
  return relativeTimeFormat;
}
