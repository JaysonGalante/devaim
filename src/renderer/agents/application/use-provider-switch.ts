import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import { SETTINGS_GATEWAY, settingsQuery } from '#renderer/settings/index.ts';
import type { Settings } from '#shared/contract';
import { AGENT_GATEWAY } from './ports.ts';
import { setProviderEnabled } from './queries.ts';

export interface ProviderSwitch {
  // Whether the provider is on, as the settings hold it, such as for the Off pill of its card. While a change is saved,
  // the provider stays as it was before, as the old card was drawn again only once the save ended: the settings are
  // written before the models are listed again. Undefined until the settings are read.
  readonly isOn: Readonly<Ref<boolean | undefined>>;
  // What the switch shows: the change while it is saved, then what the settings hold, which also puts it back when the
  // save fails.
  readonly shownIsOn: Readonly<Ref<boolean | undefined>>;
  readonly isSaving: Readonly<Ref<boolean>>;
  // Why the last change was not saved, until the user changes the switch again.
  readonly error: Readonly<Ref<Error | null>>;
  readonly change: (isOn: boolean) => void;
}

// The switch that turns a model provider on or off, such as Ollama, while keeping its sign-in. The settings hold the
// providers turned off; turning one on or off lists the models again. onSaved runs once a change is saved, such as to
// tell the screens of the old window, which list the models apart from the cache, to list them again.
export function useProviderSwitch(providerId: string, { onSaved }: { onSaved?: () => void } = {}): ProviderSwitch {
  const agents = inject(AGENT_GATEWAY);
  const settings = inject(SETTINGS_GATEWAY);
  if (!agents || !settings) throw new Error('The agents and settings gateways are not provided: createRendererApp() provides them.');
  const queryClient = useQueryClient();
  const { data } = useQuery(settingsQuery(settings));
  const { mutate, variables, isPending, error } = useMutation<Settings, Error, boolean>({
    mutationFn: (isOn) => setProviderEnabled({ queryClient, agents }, providerId, isOn),
    onSuccess: () => onSaved?.(),
  });
  const isSaved = computed(() => (data.value === undefined ? undefined : !data.value.disabledProviderIds.includes(providerId)));

  return {
    // The switch turns from what it shows, which is what the settings hold while nothing is saved.
    isOn: computed(() => (isPending.value && variables.value !== undefined ? !variables.value : isSaved.value)),
    shownIsOn: computed(() => (isPending.value ? variables.value : isSaved.value)),
    isSaving: isPending,
    error,
    change: (on) => {
      mutate(on);
    },
  };
}
