import type { Language } from './languages.ts';
import en from './locales/en.json' with { type: 'json' };
import fr from './locales/fr.json' with { type: 'json' };
import type { Text } from './text.ts';

type Locale = Partial<Record<string, string>>;

const PLACEHOLDER = /\{(\w+)\}/g;
const LOCALES: Record<Language, Locale> = { en, fr };

export const renderEnglish = createTextRenderer('en');

export function createTextRenderer(language: Language, locales: Record<Language, Locale> = LOCALES) {
  const renderText = (value: Text): string => {
    if ('raw' in value) return value.raw;
    if ('items' in value) return value.items.map((item) => (typeof item === 'string' ? item : renderText(item))).join(value.separator);
    const template = locales[language][value.key] ?? locales.en[value.key] ?? value.key;
    return template.replace(PLACEHOLDER, (placeholder, name: string) => {
      const param = value.params[name];
      if (param === undefined) return placeholder;
      return param !== null && typeof param === 'object' ? renderText(param) : String(param);
    });
  };
  return renderText;
}
