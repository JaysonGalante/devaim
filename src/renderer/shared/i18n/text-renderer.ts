import type { InjectionKey, Plugin } from 'vue';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import type { Text } from '#shared/i18n/text.ts';

export type TextRenderer = (content: Text | string) => string;

export const TEXT_RENDERER: InjectionKey<TextRenderer> = Symbol('text renderer');
export const LANGUAGE: InjectionKey<Language> = Symbol('language');

export function createI18n(language: Language): Plugin {
  const renderInLanguage = createTextRenderer(language);
  const render: TextRenderer = (content) => (typeof content === 'string' ? content : renderInLanguage(content));
  return {
    install(app) {
      app.provide(TEXT_RENDERER, render);
      app.provide(LANGUAGE, language);
    },
  };
}
