import { hasInjectionContext, inject } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { LANGUAGE } from './text-renderer.ts';

// The language of the app, for what the locale files do not hold, such as dates and numbers: changing it reloads the
// window, so it does not change while a screen is shown.
export function useLanguage(): Language {
  if (!hasInjectionContext()) throw new Error('Call useLanguage() in setup(): it reads the language that the i18n plugin provides.');
  const language = inject(LANGUAGE, null);
  if (!language) throw new Error('useLanguage() needs the i18n plugin: install createI18n(language) on the app.');
  return language;
}
