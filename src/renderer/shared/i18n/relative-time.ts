import type { Language } from '#shared/i18n/languages.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';

const RELATIVE_TIME_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];
// A date this little ahead of now is the clock of another machine, not the future.
const CLOCK_SKEW_SECONDS = 1;
const relativeTimeFormats = new Map<string, Intl.RelativeTimeFormat>();

// long for a sentence, "2 minutes ago"; short where there is little room, such as in a button, "2 min. ago".
export type RelativeTimeStyle = 'long' | 'short';

// How far a date is from now, in the language: "2 hours ago", "in 3 days", in whole minutes, hours or days. Under a
// minute, "just now", or "in less than a minute" for a date ahead of the clock. Pass now to draw several dates from
// the same moment.
export function formatRelativeTime(isoDate: string, language: Language, now = Date.now(), style: RelativeTimeStyle = 'long'): Text {
  const seconds = (new Date(isoDate).getTime() - now) / 1000;
  for (const [unit, unitSeconds] of RELATIVE_TIME_UNITS) {
    if (Math.abs(seconds) >= unitSeconds)
      return rawText(findRelativeTimeFormat(language, style).format(Math.round(seconds / unitSeconds), unit));
  }
  return seconds >= CLOCK_SKEW_SECONDS ? text('shared.format.lessThanMinute') : text('shared.format.justNow');
}

// How long something has gone on since a date, in the language, in whole minutes, hours or days: "2 min", "1 hr". Null under a
// minute, which says nothing yet.
export function formatDuration(isoDate: string, language: Language, now = Date.now()): Text | null {
  const seconds = (now - new Date(isoDate).getTime()) / 1000;
  const [unit, unitSeconds] = RELATIVE_TIME_UNITS.find(([, size]) => seconds >= size) ?? [];
  if (!unit || !unitSeconds) return null;
  return rawText(new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'short' }).format(Math.floor(seconds / unitSeconds)));
}

// How long something took so far, to the second, then to the minute from one hour on: "12 sec", "1 min 12 sec", "2 hr 5 min".
export function formatElapsedTime(milliseconds: number, language: Language): Text {
  const seconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const format = (count: number, unit: string) =>
    new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'short' }).format(count);
  if (hours > 0) return rawText(`${format(hours, 'hour')} ${format(minutes % 60, 'minute')}`);
  return rawText([...(minutes > 0 ? [format(minutes, 'minute')] : []), format(seconds % 60, 'second')].join(' '));
}

function findRelativeTimeFormat(language: Language, style: RelativeTimeStyle): Intl.RelativeTimeFormat {
  const key = `${language} ${style}`;
  const known = relativeTimeFormats.get(key);
  if (known) return known;
  const relativeTimeFormat = new Intl.RelativeTimeFormat(language, { numeric: 'auto', style });
  relativeTimeFormats.set(key, relativeTimeFormat);
  return relativeTimeFormat;
}
