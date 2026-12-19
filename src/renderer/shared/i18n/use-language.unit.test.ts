import { render, screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { createApp, defineComponent, h } from 'vue';
import { createI18n } from './text-renderer.ts';
import { useLanguage } from './use-language.ts';

describe('useLanguage', () => {
  it('gives the language the i18n plugin was installed with', () => {
    const LanguageCode = defineComponent(() => {
      const language = useLanguage();
      return () => h('p', {}, language);
    });

    render(LanguageCode, { global: { plugins: [createI18n('fr')] } });

    expect(screen.getByText('fr')).toBeDefined();
  });

  it('fails with a clear message in an app without the i18n plugin', () => {
    const app = createApp({});

    const useLanguageWithoutPlugin = () => app.runWithContext(() => useLanguage());

    expect(useLanguageWithoutPlugin).toThrow('useLanguage() needs the i18n plugin: install createI18n(language) on the app.');
  });

  it('fails with a clear message outside setup()', () => {
    const useLanguageOutsideSetup = () => useLanguage();

    expect(useLanguageOutsideSetup).toThrow('Call useLanguage() in setup(): it reads the language that the i18n plugin provides.');
  });
});
