import { LANGUAGES, type Language, type TranslationParams, translate } from '../../shared/i18n/translate.ts';
import { devaim } from './api.ts';

const currentLanguage: Language = devaim.appLanguage;
document.documentElement.lang = currentLanguage;

export { LANGUAGES };

export function t(text: string, params?: TranslationParams): string {
  return translate(currentLanguage, text, params);
}

export function getLanguage(): Language {
  return currentLanguage;
}
