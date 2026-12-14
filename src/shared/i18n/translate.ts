import en from './locales/en.json' with { type: 'json' };
import fr from './locales/fr.json' with { type: 'json' };

export type Language = 'en' | 'fr';

export type MessageKey = keyof typeof en;

export type TranslationParams = Record<string, string | number>;

type Locale = Partial<Record<string, string>>;

export const LANGUAGES: ReadonlyArray<{ code: Language; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'fr', label: 'Français' },
];

const PLACEHOLDER = /\{(\w+)\}/g;

export const translate = createTranslator({ en, fr });

export function createTranslator(locales: Record<Language, Locale>) {
  return (language: Language, key: MessageKey, params: TranslationParams = {}): string => {
    const template = locales[language][key] ?? locales.en[key] ?? key;
    return template.replace(PLACEHOLDER, (placeholder, name: string) => (name in params ? String(params[name]) : placeholder));
  };
}

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some((language) => language.code === value);
}
