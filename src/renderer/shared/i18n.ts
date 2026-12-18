import type { Language } from '#shared/i18n/languages.ts';
import { windowData } from './window-data.ts';

// The language of the app, which the window reads when it opens: changing it reloads the window.
export function getLanguage(): Language {
  return windowData().desktop.appLanguage;
}
