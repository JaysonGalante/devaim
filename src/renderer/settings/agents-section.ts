import { buildButton, h, setText } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { getLanguage } from '#renderer/shared/i18n.ts';
import { loadModelsInto } from '#renderer/shared/model-catalog.ts';
import { createModelPicker } from '#renderer/shared/model-picker.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import { LANGUAGES, type Language } from '#shared/i18n/languages.ts';
import { type MessageKey, type Text, text } from '#shared/i18n/text.ts';
import type { SettingsContext } from './settings-context.ts';

const AGENT_LANGUAGES: Array<{ value: string; label: MessageKey }> = [
  { value: 'English', label: 'settings.agents.english' },
  { value: 'French', label: 'settings.agents.french' },
  { value: 'Spanish', label: 'settings.agents.spanish' },
  { value: 'German', label: 'settings.agents.german' },
  { value: 'Italian', label: 'settings.agents.italian' },
  { value: 'Portuguese', label: 'settings.agents.portuguese' },
  { value: 'Dutch', label: 'settings.agents.dutch' },
];

export function createAgentsSection(context: SettingsContext): Panel {
  const settings = context.getSettings();
  const appLanguageSelect = h(
    'select',
    { id: 'app-language', class: 'select select-narrow' },
    LANGUAGES.map((language) => h('option', { value: language.code }, language.label)),
  );
  appLanguageSelect.value = getLanguage();
  const agentLanguageSelect = h(
    'select',
    { id: 'agent-language', class: 'select select-narrow' },
    h('option', { value: '' }, text('settings.agents.sameAsMessages')),
    AGENT_LANGUAGES.map(({ value, label }) => h('option', { value }, text(label))),
  );
  agentLanguageSelect.value = settings.agentLanguage;
  const autoModeInput = h('input', { id: 'default-auto-mode', type: 'checkbox', checked: settings.defaultAutoMode });
  const modelPicker = createModelPicker({ model: settings.defaultModel, variant: settings.defaultVariant });
  const status = h('p', { class: 'field-hint', role: 'status' });
  loadModelsInto(modelPicker);

  const field = (label: HTMLElement, control: HTMLElement, hint: Text | string) =>
    h('div', { class: 'field' }, label, control, h('p', { class: 'field-hint' }, hint));
  const element = h(
    'div',
    { class: 'settings-section' },
    h('h2', { class: 'settings-section-title' }, text('settings.agents.title')),
    h(
      'form',
      { class: 'settings-form', onSubmit: save },
      field(
        h('label', { class: 'field-label', for: 'app-language' }, text('settings.agents.appLanguage')),
        appLanguageSelect,
        text('settings.agents.appLanguageHint'),
      ),
      field(
        h('label', { class: 'field-label', for: 'agent-language' }, text('settings.agents.agentLanguage')),
        agentLanguageSelect,
        text('settings.agents.agentLanguageHint'),
      ),
      field(
        h('span', { class: 'field-label' }, text('settings.agents.defaultModel')),
        modelPicker.element,
        text('settings.agents.defaultModelHint'),
      ),
      field(
        h('label', { class: 'checkbox-option', for: 'default-auto-mode' }, autoModeInput, text('settings.agents.autoMode')),
        h('span'),
        text('settings.agents.autoModeHint'),
      ),
      h(
        'div',
        { class: 'form-actions' },
        buildButton(text('common.save'), () => {}, { variant: 'primary', size: 'regular', type: 'submit' }),
        status,
      ),
    ),
  );
  return {
    element,
    onShow() {
      const latest = context.getSettings();
      modelPicker.setValue({ model: latest.defaultModel, variant: latest.defaultVariant });
    },
  };

  async function save(event: Event): Promise<void> {
    event.preventDefault();
    const appLanguage = appLanguageSelect.value as Language;
    try {
      await context.saveSettings({
        appLanguage,
        agentLanguage: agentLanguageSelect.value,
        defaultAutoMode: autoModeInput.checked,
        defaultModel: modelPicker.getValue().model,
        defaultVariant: modelPicker.getValue().variant,
      });
      if (appLanguage !== getLanguage()) {
        window.location.reload();
        return;
      }
      setText(status, text('settings.agents.saved'));
    } catch (error) {
      setText(status, formatError(error));
    }
  }
}
