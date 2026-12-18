import type { IssueSummary } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { getLocale } from '#shared/i18n/languages.ts';
import { type Text, type TranslatableText, rawText, text } from '#shared/i18n/text.ts';
import { getLanguage } from './i18n.ts';

const RELATIVE_TIME_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];
const CLOCK_SKEW_SECONDS = 1;
const FILE_SIZE_UNITS: Array<[string, number]> = [
  ['gigabyte', 1e9],
  ['megabyte', 1e6],
  ['kilobyte', 1e3],
];
// Built on first use: the language comes with the window data, which index.ts connects after this module loads.
let relativeTimeFormat: Intl.RelativeTimeFormat | null = null;

export function formatError(error: unknown): TranslatableText {
  return describeError(error);
}

export function formatRelativeTime(isoDate: string): Text {
  const seconds = (new Date(isoDate).getTime() - Date.now()) / 1000;
  relativeTimeFormat ??= new Intl.RelativeTimeFormat(getLanguage(), { numeric: 'auto' });
  for (const [unit, unitSeconds] of RELATIVE_TIME_UNITS) {
    if (Math.abs(seconds) >= unitSeconds) return rawText(relativeTimeFormat.format(Math.round(seconds / unitSeconds), unit));
  }
  return seconds >= CLOCK_SKEW_SECONDS ? text('shared.format.lessThanMinute') : text('shared.format.justNow');
}

export function formatDateTime(isoDate: string): string {
  return new Date(isoDate).toLocaleString(getLocale(getLanguage()), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatFileSize(bytes: number): string {
  const [unit, unitBytes] = FILE_SIZE_UNITS.find(([, size]) => bytes >= size) ?? ['byte', 1];
  return new Intl.NumberFormat(getLanguage(), { style: 'unit', unit, maximumSignificantDigits: 3 }).format(bytes / unitBytes);
}

export function formatIssueReference(issue: IssueSummary): Text {
  if (issue.source === 'none') return text('shared.format.noIssue');
  return issue.source === 'github' ? rawText(`#${issue.number}`) : text('shared.format.trelloCard');
}

export function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
