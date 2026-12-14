import { LANGUAGES, type Language, type MessageKey, type TranslationParams, translate } from '#shared/i18n/translate.ts';
import { devaim } from './api.ts';

const currentLanguage: Language = devaim.appLanguage;
document.documentElement.lang = currentLanguage;

export { LANGUAGES };

export function t(key: MessageKey, params?: TranslationParams): string {
  return translate(currentLanguage, key, params);
}

export function getLanguage(): Language {
  return currentLanguage;
}
