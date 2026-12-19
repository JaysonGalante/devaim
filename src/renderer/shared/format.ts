import type { IssueSummary } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { getLocale } from '#shared/i18n/languages.ts';
import { type Text, type TranslatableText, rawText, text } from '#shared/i18n/text.ts';
import { getLanguage } from './i18n.ts';
import { formatRelativeTime as formatRelativeTimeIn } from './i18n/relative-time.ts';

const FILE_SIZE_UNITS: Array<[string, number]> = [
  ['gigabyte', 1e9],
  ['megabyte', 1e6],
  ['kilobyte', 1e3],
];

export function formatError(error: unknown): TranslatableText {
  return describeError(error);
}

// The language comes with the window data, which index.ts connects after this module loads: read it on each call.
export function formatRelativeTime(isoDate: string): Text {
  return formatRelativeTimeIn(isoDate, getLanguage());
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
