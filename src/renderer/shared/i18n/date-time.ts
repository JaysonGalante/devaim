import { type Language, getLocale } from '#shared/i18n/languages.ts';

// The day and the time of a date, in the language: "Mon 21 Dec, 12:00".
export function formatDateTime(isoDate: string, language: Language): string {
  return new Date(isoDate).toLocaleString(getLocale(language), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
