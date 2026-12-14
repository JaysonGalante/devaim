import { buildButton, h } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { LANGUAGES, getLanguage, t } from '#renderer/shared/i18n.ts';
import { loadModelsInto } from '#renderer/shared/model-catalog.ts';
import { createModelPicker } from '#renderer/shared/model-picker.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { Language, MessageKey } from '#shared/i18n/translate.ts';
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
    h('option', { value: '' }, t('settings.agents.sameAsMessages')),
    AGENT_LANGUAGES.map(({ value, label }) => h('option', { value }, t(label))),
  );
  agentLanguageSelect.value = settings.agentLanguage;
  const autoModeInput = h('input', { id: 'default-auto-mode', type: 'checkbox', checked: settings.defaultAutoMode });
  const modelPicker = createModelPicker({ model: settings.defaultModel, variant: settings.defaultVariant });
  const status = h('p', { class: 'field-hint', role: 'status' });
  loadModelsInto(modelPicker);

  const field = (label: HTMLElement, control: HTMLElement, hint: string) =>
    h('div', { class: 'field' }, label, control, h('p', { class: 'field-hint' }, hint));
  const element = h(
    'div',
    { class: 'settings-section' },
    h('h2', { class: 'settings-section-title' }, t('settings.agents.title')),
    h(
      'form',
      { class: 'settings-form', onSubmit: save },
      field(
        h('label', { class: 'field-label', for: 'app-language' }, t('settings.agents.appLanguage')),
        appLanguageSelect,
        t('settings.agents.appLanguageHint'),
      ),
      field(
        h('label', { class: 'field-label', for: 'agent-language' }, t('settings.agents.agentLanguage')),
        agentLanguageSelect,
        t('settings.agents.agentLanguageHint'),
      ),
      field(
        h('span', { class: 'field-label' }, t('settings.agents.defaultModel')),
        modelPicker.element,
        t('settings.agents.defaultModelHint'),
      ),
      field(
        h('label', { class: 'checkbox-option', for: 'default-auto-mode' }, autoModeInput, t('settings.agents.autoMode')),
        h('span'),
        t('settings.agents.autoModeHint'),
      ),
      h(
        'div',
        { class: 'form-actions' },
        buildButton(t('common.save'), () => {}, { variant: 'primary', size: 'regular', type: 'submit' }),
        status,
      ),
    ),
  );
  return { element };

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
      status.textContent = t('settings.agents.saved');
    } catch (error) {
      status.textContent = formatError(error);
    }
  }
}
