export type Language = 'en' | 'fr';

export const LANGUAGES: ReadonlyArray<{ code: Language; label: string; locale: string }> = [
  { code: 'en', label: 'English', locale: 'en-GB' },
  { code: 'fr', label: 'Français', locale: 'fr-FR' },
];
const DEFAULT_LANGUAGE: Language = 'en';
const LANGUAGE_SUBTAG = /^[a-z]+/i;

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some((language) => language.code === value);
}

export function resolveLanguage(systemLocale: string): Language {
  const subtag = systemLocale.match(LANGUAGE_SUBTAG)?.[0].toLowerCase();
  return isLanguage(subtag) ? subtag : DEFAULT_LANGUAGE;
}

export function getLocale(language: Language): string {
  const match = LANGUAGES.find(({ code }) => code === language);
  if (!match) throw new Error(`No locale for the language ${language}.`);
  return match.locale;
}
