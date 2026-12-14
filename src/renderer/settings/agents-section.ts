import { buildButton, h } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { LANGUAGES, getLanguage, t } from '#renderer/shared/i18n.ts';
import { loadModelsInto } from '#renderer/shared/model-catalog.ts';
import { createModelPicker } from '#renderer/shared/model-picker.ts';
import type { Panel } from '#renderer/shared/panel.ts';
import type { Language } from '#shared/i18n/translate.ts';
import type { SettingsContext } from './settings-context.ts';

const AGENT_LANGUAGES = ['English', 'French', 'Spanish', 'German', 'Italian', 'Portuguese', 'Dutch'];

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
    h('option', { value: '' }, t('Same as my messages')),
    AGENT_LANGUAGES.map((language) => h('option', { value: language }, t(language))),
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
    h('h2', { class: 'settings-section-title' }, t('Language and agents')),
    h(
      'form',
      { class: 'settings-form', onSubmit: save },
      field(
        h('label', { class: 'field-label', for: 'app-language' }, t('Language of the app')),
        appLanguageSelect,
        t('The app reloads in the new language. The terminals keep running.'),
      ),
      field(
        h('label', { class: 'field-label', for: 'agent-language' }, t('Language of the agents')),
        agentLanguageSelect,
        t('The agents write their messages and reports in this language. Code, branch names and commits stay in English.'),
      ),
      field(
        h('span', { class: 'field-label' }, t('Default model for new projects')),
        modelPicker.element,
        t(
          'Each project can change it. With “OpenCode default”, OpenCode picks the model, and may pick one of its free models if you turned them on in Model providers. They send your prompts to third parties.',
        ),
      ),
      field(
        h('label', { class: 'checkbox-option', for: 'default-auto-mode' }, autoModeInput, t('Turn on auto mode in new projects')),
        h('span'),
        t('Auto mode approves the agent permissions without asking. The connectors you turned off stay blocked.'),
      ),
      h(
        'div',
        { class: 'form-actions' },
        buildButton(t('Save'), () => {}, { variant: 'primary', size: 'regular', type: 'submit' }),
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
      status.textContent = t('Saved. It applies to agents started from now on.');
    } catch (error) {
      status.textContent = formatError(error);
    }
  }
}
