import { h } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { THEMES, type Theme } from '#shared/contract';
import type { SettingsContext } from './settings-context.ts';

export function createAppearanceSection(context: SettingsContext): Panel {
  const themeLabels: Record<Theme, string> = {
    system: t('settings.appearance.system'),
    dark: t('settings.appearance.dark'),
    light: t('settings.appearance.light'),
  };
  const choices = THEMES.map((theme) => ({
    theme,
    input: h('input', { type: 'radio', name: 'theme', value: theme, onChange: () => saveTheme(theme) }),
  }));
  const status = h('p', { class: 'field-hint', role: 'status' });
  const element = h(
    'div',
    { class: 'settings-section' },
    h('h2', { class: 'settings-section-title' }, t('settings.appearance.title')),
    h(
      'fieldset',
      { class: 'field', 'aria-describedby': 'theme-hint' },
      h('legend', { class: 'field-label' }, t('settings.appearance.theme')),
      h(
        'div',
        { class: 'radio-row' },
        choices.map(({ theme, input }) => h('label', { class: 'radio-option' }, input, themeLabels[theme])),
      ),
      h('p', { id: 'theme-hint', class: 'field-hint' }, t('settings.appearance.systemHint')),
    ),
    status,
  );
  return { element, onShow: render };

  function render(): void {
    const { theme } = context.getSettings();
    for (const choice of choices) choice.input.checked = choice.theme === theme;
  }

  async function saveTheme(theme: Theme): Promise<void> {
    status.textContent = '';
    try {
      await context.saveSettings({ theme });
    } catch (error) {
      status.textContent = formatError(error);
      render();
    }
  }
}
