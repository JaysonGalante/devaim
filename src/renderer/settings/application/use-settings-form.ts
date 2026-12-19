import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, type ShallowRef, type WritableComputedRef, computed, inject, shallowRef } from 'vue';
import type { Settings, SettingsChanges } from '#shared/contract';
import { SETTINGS_GATEWAY } from './ports.ts';
import { settingsQuery, updateSettings } from './queries.ts';

// Whether the change of each field is what a save sent, by value, such as a model picked again while the save ran with
// the effort it sent. Typed over every field, so that a new field of a form needs its own comparison.
export type SentComparisons<Form> = { readonly [Key in keyof Form]-?: (change: Form[Key], sent: Form[Key]) => boolean };

export interface SettingsFormRules<Form> {
  // The fields of the form as the settings hold them.
  readonly read: (settings: Settings) => Form;
  // The changes of the settings a save sends for the fields the form shows.
  readonly toChanges: (form: Form) => SettingsChanges;
  readonly isSent: SentComparisons<Form>;
  // Runs once a save succeeds, before the fields it saved follow the settings again. True when it reloads the window,
  // such as for a new language of the app: the form then forgets nothing and tells nothing.
  readonly onSaved?: (sent: Form) => boolean;
}

// How the last save that ended went: saved, or why it was not.
export type SaveOutcome = { readonly isSaved: true } | { readonly isSaved: false; readonly error: Error };

export interface SettingsForm<Form> {
  // A field of the form: what the settings hold, until the user changes it. Undefined until the settings are read.
  readonly field: <Key extends keyof Form>(key: Key) => WritableComputedRef<Form[Key] | undefined>;
  readonly isSaving: Readonly<Ref<boolean>>;
  // Null until the first save ends, then kept until the next one ends.
  readonly lastSave: Readonly<Ref<SaveOutcome | null>>;
  readonly save: () => void;
}

// A form of settings saved with a button, such as Settings → Language and agents or a form of Settings → Accounts. Each
// field follows the settings, even when another screen or the main process changes them, such as an import from Claude
// Code, until the user changes it: it then keeps the user's choice until a save succeeds. A save sends the values the
// form shows. Once it succeeds, the fields whose change it sent follow the settings again, and those the user changed
// again while it ran keep the new change. So a form left open never saves back, in a field the user did not change, a
// value that changed since the form was drawn.
export function useSettingsForm<Form extends object>(rules: SettingsFormRules<Form>): SettingsForm<Form> {
  const settings = inject(SETTINGS_GATEWAY);
  if (!settings) throw new Error('The settings gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const { data } = useQuery(settingsQuery(settings));
  // shallowRef<Partial<Form>>() would unwrap the refs of a generic form, which a form holds none of.
  const changes: ShallowRef<Partial<Form>> = shallowRef({});
  const lastSave = shallowRef<SaveOutcome | null>(null);
  const form = computed((): Form | undefined => data.value && { ...rules.read(data.value), ...changes.value });

  const { mutate, isPending } = useMutation<Settings, Error, Form>({
    mutationFn: (sent) => updateSettings({ queryClient, settings }, rules.toChanges(sent)),
    onSuccess: (_, sent) => {
      if (rules.onSaved?.(sent)) return;
      changes.value = forgetSaved<Form>(changes.value, sent, rules.isSent);
      lastSave.value = { isSaved: true };
    },
    onError: (error) => {
      lastSave.value = { isSaved: false, error };
    },
  });

  return {
    field: (key) =>
      computed({
        get: () => form.value?.[key],
        set: (value) => {
          if (value === undefined) return;
          const changed: Partial<Form> = { ...changes.value };
          changed[key] = value;
          changes.value = changed;
        },
      }),
    isSaving: isPending,
    lastSave,
    save: () => {
      if (form.value) mutate(form.value);
    },
  };
}

// The changes the user made while the save ran stay; those it saved go, so that their fields follow the settings.
function forgetSaved<Form>(changes: Partial<Form>, sent: Form, isSent: SentComparisons<Form>): Partial<Form> {
  const kept: Partial<Form> = {};
  for (const key of Object.keys(changes) as Array<keyof Form>) {
    if (!isFieldSent<Form, typeof key>(key, changes[key], sent[key], isSent)) kept[key] = changes[key];
  }
  return kept;
}

function isFieldSent<Form, Key extends keyof Form>(
  key: Key,
  change: Form[Key] | undefined,
  sent: Form[Key],
  isSent: SentComparisons<Form>,
): boolean {
  return change !== undefined && isSent[key](change, sent);
}
