import type { IssueSummary } from '#shared/contract';
import { type TranslatableText, decodeErrorMessage } from '#shared/errors.ts';
import { getLanguage, t } from './i18n.ts';

const RELATIVE_TIME_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];
const relativeTimeFormat = new Intl.RelativeTimeFormat(getLanguage(), { numeric: 'auto' });
const CLOCK_SKEW_SECONDS = 1;
const FILE_SIZE_UNITS: Array<[string, number]> = [
  ['gigabyte', 1e9],
  ['megabyte', 1e6],
  ['kilobyte', 1e3],
];

export function formatError(error: unknown): string {
  return translateText(decodeErrorMessage(error instanceof Error ? error.message : String(error)));
}

export function translateText({ key, params }: TranslatableText): string {
  return t(key, params);
}

export function formatRelativeTime(isoDate: string): string {
  const seconds = (new Date(isoDate).getTime() - Date.now()) / 1000;
  for (const [unit, unitSeconds] of RELATIVE_TIME_UNITS) {
    if (Math.abs(seconds) >= unitSeconds) return relativeTimeFormat.format(Math.round(seconds / unitSeconds), unit);
  }
  return seconds >= CLOCK_SKEW_SECONDS ? t('shared.format.lessThanMinute') : t('shared.format.justNow');
}

export function formatDateTime(isoDate: string): string {
  return new Date(isoDate).toLocaleString(getLanguage() === 'fr' ? 'fr-FR' : 'en-GB', {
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

export function formatIssueReference(issue: IssueSummary): string {
  if (issue.source === 'none') return t('shared.format.noIssue');
  return issue.source === 'github' ? `#${issue.number}` : t('shared.format.trelloCard');
}

export function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function filterByQuery<Item>(items: Item[], query: string, describe: (item: Item) => string): Item[] {
  const normalizedQuery = query.trim().toLowerCase();
  return normalizedQuery ? items.filter((item) => describe(item).toLowerCase().includes(normalizedQuery)) : items;
}
