import { render, screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { createApp, defineComponent, h } from 'vue';
import { text } from '#shared/i18n/text.ts';
import { createI18n } from './text-renderer.ts';
import { useText } from './use-text.ts';

describe('useText', () => {
  it('names a control in the language the i18n plugin was installed with', () => {
    const CloseButton = defineComponent(() => {
      const renderInWindowLanguage = useText();
      return () => h('button', { type: 'button', 'aria-label': renderInWindowLanguage(text('common.close')) }, '×');
    });

    render(CloseButton, { global: { plugins: [createI18n('fr')] } });

    expect(screen.getByRole('button', { name: 'Fermer' })).toBeDefined();
  });

  it('fails with a clear message in an app without the i18n plugin', () => {
    const app = createApp({});

    const useTextWithoutPlugin = () => app.runWithContext(() => useText());

    expect(useTextWithoutPlugin).toThrow('useText() needs the i18n plugin: install createI18n(language) on the app.');
  });

  it('fails with a clear message outside setup()', () => {
    const useTextOutsideSetup = () => useText();

    expect(useTextOutsideSetup).toThrow('Call useText() in setup(): it reads the renderer that the i18n plugin provides.');
  });
});
