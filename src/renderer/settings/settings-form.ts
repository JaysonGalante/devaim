import { buildButton, h } from '#renderer/shared/dom.ts';
import { formatError } from '#renderer/shared/format.ts';
import { t } from '#renderer/shared/i18n.ts';
import type { EditableSettings, SecretName } from '#shared/contract';
import type { SettingsContext } from './settings-context.ts';

type TextSettingName = { [Name in keyof EditableSettings]: EditableSettings[Name] extends string ? Name : never }[keyof EditableSettings];

interface FieldDefinition<Name extends string> {
  name: Name;
  label: string;
  hint?: string;
  placeholder?: string;
}

export function createSettingsForm({
  context,
  fields = [],
  secrets = [],
}: {
  context: SettingsContext;
  fields?: Array<FieldDefinition<TextSettingName>>;
  secrets?: Array<FieldDefinition<SecretName>>;
}): HTMLFormElement {
  const settings = context.getSettings();
  const savedPlaceholder = t('settings.form.savedPlaceholder');
  const inputs = fields.map((field) => ({
    field,
    input: h('input', {
      id: `setting-${field.name}`,
      class: 'input',
      type: 'text',
      value: settings[field.name] ?? '',
      placeholder: field.placeholder,
    }),
  }));
  const secretInputs = secrets.map((field) => ({
    field,
    input: h('input', {
      id: `setting-${field.name}`,
      class: 'input',
      type: 'password',
      autocomplete: 'off',
      placeholder: settings.savedSecrets[field.name] ? savedPlaceholder : '',
    }),
  }));
  const status = h('p', { class: 'field-hint', role: 'status' });

  return h(
    'form',
    { class: 'settings-form', onSubmit: save },
    [...inputs, ...secretInputs].map(({ field, input }) =>
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field-label', for: input.id }, field.label),
        input,
        field.hint ? h('p', { class: 'field-hint' }, field.hint) : null,
      ),
    ),
    h(
      'div',
      { class: 'form-actions' },
      buildButton(t('common.save'), () => {}, { variant: 'primary', size: 'regular', type: 'submit' }),
      status,
    ),
  );

  async function save(event: Event): Promise<void> {
    event.preventDefault();
    status.textContent = t('settings.form.saving');
    try {
      const secretValues = Object.fromEntries(
        secretInputs.map(({ field, input }) => [field.name, input.value.trim()]).filter(([, value]) => value),
      );
      await context.saveSettings({
        ...Object.fromEntries(inputs.map(({ field, input }) => [field.name, input.value.trim()])),
        ...(Object.keys(secretValues).length > 0 && { secrets: secretValues }),
      });
      for (const { input } of secretInputs) {
        input.value = '';
        input.placeholder = savedPlaceholder;
      }
      status.textContent = t('settings.form.saved');
    } catch (error) {
      status.textContent = formatError(error);
    }
  }
}
