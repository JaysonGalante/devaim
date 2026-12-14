import type { Language } from '#shared/i18n/languages.ts';
import { devaim } from './api.ts';

const currentLanguage: Language = devaim.appLanguage;
document.documentElement.lang = currentLanguage;

export function getLanguage(): Language {
  return currentLanguage;
}
