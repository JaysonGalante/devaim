import fr from './locales/fr.ts';

export type Language = 'en' | 'fr';

export type TranslationParams = Record<string, string | number>;

export const LANGUAGES: ReadonlyArray<{ code: Language; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'fr', label: 'Français' },
];

const DICTIONARIES: Partial<Record<Language, Record<string, string>>> = { fr };
const PLACEHOLDER = /\{(\w+)\}/g;

export function translate(language: Language, text: string, params: TranslationParams = {}): string {
  const template = DICTIONARIES[language]?.[text] ?? text;
  return template.replace(PLACEHOLDER, (placeholder, name: string) => (name in params ? String(params[name]) : placeholder));
}

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some((language) => language.code === value);
}
