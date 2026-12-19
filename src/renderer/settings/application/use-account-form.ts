import { useQuery } from '@tanstack/vue-query';
import { type Ref, type WritableComputedRef, computed, inject } from 'vue';
import type { SecretName, SettingsChanges } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { AccountField } from '../domain/accounts.ts';
import { SETTINGS_GATEWAY } from './ports.ts';
import { settingsQuery } from './queries.ts';
import { type SentComparisons, useSettingsForm } from './use-settings-form.ts';

// The values of the fields of a form, by name.
export type AccountFormValues = Readonly<Record<string, string>>;

export interface AccountForm {
  // What each field shows: the setting the settings hold, until the user changes it, or the token the user typed,
  // which the settings never give back. Each field is empty until the settings are read.
  readonly values: WritableComputedRef<AccountFormValues>;
  // The tokens of the form that the settings hold.
  readonly savedTokens: Readonly<Ref<ReadonlySet<SecretName>>>;
  // Saving, saved, or why the last save failed, until the next save starts.
  readonly status: Readonly<Ref<Text | null>>;
  readonly save: () => void;
}

// A form of Settings → Accounts, such as the Trello API key and token, by the rule of the forms of Settings
// (useSettingsForm()). A save sends the settings without the spaces around them, and the tokens the user typed, if any.
// Once it succeeds, the token fields are empty again, and each setting shows what the settings hold.
export function useAccountForm(fields: readonly AccountField[]): AccountForm {
  const settings = inject(SETTINGS_GATEWAY);
  if (!settings) throw new Error('The settings gateway is not provided: createRendererApp() provides it.');
  const { data } = useQuery(settingsQuery(settings));
  const isSent: SentComparisons<AccountFormValues> = Object.fromEntries(
    fields.map(({ name }) => [name, (change: string, sent: string) => change === sent]),
  );
  const form = useSettingsForm<AccountFormValues>({
    read: (saved) => Object.fromEntries(fields.map((field) => [field.name, field.isToken ? '' : saved[field.name]])),
    toChanges: (values) => toSettingsChanges(fields, values),
    isSent,
  });
  const fieldValues = new Map(fields.map(({ name }) => [name, form.field(name)]));

  return {
    values: computed({
      get: () => Object.fromEntries(fields.map(({ name }) => [name, fieldValues.get(name)?.value ?? ''])),
      set: (values) => {
        for (const [name, field] of fieldValues) {
          const value = values[name];
          if (value !== undefined && value !== field.value) field.value = value;
        }
      },
    }),
    savedTokens: computed(
      () => new Set(fields.flatMap((field) => (field.isToken && data.value?.savedSecrets[field.name] ? [field.name] : []))),
    ),
    status: computed(() => {
      if (form.isSaving.value) return text('settings.form.saving');
      const lastSave = form.lastSave.value;
      if (!lastSave) return null;
      return lastSave.isSaved ? text('settings.form.saved') : describeError(lastSave.error);
    }),
    save: form.save,
  };
}

// The settings of the form without the spaces around them, and the tokens the user typed, without them too: an empty
// token is not sent, as it would replace nothing.
function toSettingsChanges(fields: readonly AccountField[], values: AccountFormValues): SettingsChanges {
  const changes: SettingsChanges = {};
  const tokens: Partial<Record<SecretName, string>> = {};
  for (const field of fields) {
    const value = (values[field.name] ?? '').trim();
    if (!field.isToken) changes[field.name] = value;
    else if (value) tokens[field.name] = value;
  }
  return Object.keys(tokens).length > 0 ? { ...changes, secrets: tokens } : changes;
}
