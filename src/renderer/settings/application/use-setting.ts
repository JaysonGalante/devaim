import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import type { EditableSettings, Settings } from '#shared/contract';
import { SETTINGS_GATEWAY } from './ports.ts';
import { settingsQuery, updateSettings } from './queries.ts';

export interface SettingChoice<Value> {
  // The value the settings hold, or the one the user chose while it is saved. Undefined until the settings are read.
  readonly value: Readonly<Ref<Value | undefined>>;
  // Why the last change was not saved, until the user changes the setting again.
  readonly error: Readonly<Ref<Error | null>>;
  readonly change: (value: Value) => void;
}

// A setting saved as soon as the user changes it, such as the theme or a switch of Settings. A change that fails leaves
// the value the settings hold. Only the last change counts: an earlier one that fails while the last one is saved shows
// no error and does not move the value. The key is one setting: an explicit union of keys, which no screen writes, would
// let change() save the value of one setting under another. onSaved runs once each change is saved, such as to tell the
// screens of the old window, which list the models apart from the cache, that the free models came or went.
export function useSetting<Key extends keyof EditableSettings>(
  key: Key,
  { onSaved }: { onSaved?: () => void } = {},
): SettingChoice<EditableSettings[Key]> {
  const settings = inject(SETTINGS_GATEWAY);
  if (!settings) throw new Error('The settings gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const { data } = useQuery(settingsQuery(settings));
  // The mutation takes the changes, not the value: with the value of a generic key, vue-query's types give any.
  const { mutate, variables, isPending, error } = useMutation<Settings, Error, Partial<EditableSettings>>({
    mutationFn: (changes) => updateSettings({ queryClient, settings }, changes),
    onSuccess: () => onSaved?.(),
  });

  return {
    // The value goes to the change while it is saved, then back to the settings: a control bound to it is drawn again
    // only when the value changes, so this is also what puts it back on the saved value when the save fails.
    value: computed(() => (isPending.value ? variables.value?.[key] : data.value?.[key])),
    error,
    change: (value) => {
      const changes: Partial<EditableSettings> = {};
      changes[key] = value;
      mutate(changes);
    },
  };
}
