import type { Language } from '#shared/i18n/languages.ts';

const FILE_SIZE_UNITS: Array<[string, number]> = [
  ['gigabyte', 1e9],
  ['megabyte', 1e6],
  ['kilobyte', 1e3],
];

// The size of a file in the language, in the largest unit it fills, to three significant digits: "206 MB" in English,
// "206 Mo" in French.
export function formatFileSize(bytes: number, language: Language): string {
  const [unit, unitBytes] = FILE_SIZE_UNITS.find(([, size]) => bytes >= size) ?? ['byte', 1];
  return new Intl.NumberFormat(language, { style: 'unit', unit, maximumSignificantDigits: 3 }).format(bytes / unitBytes);
}
