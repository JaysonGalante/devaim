import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, type WritableComputedRef, computed, inject, shallowRef } from 'vue';
import { SETTINGS_GATEWAY, settingsQuery, updateSettings } from '#renderer/settings/index.ts';
import { useLanguage } from '#renderer/shared/i18n/index.ts';
import type { ModelList, Settings, SettingsChanges } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { type ModelSelection, NO_MODELS, describeModelChoices } from '../domain/model-choices.ts';
import { AGENT_GATEWAY } from './ports.ts';
import { modelsQuery } from './queries.ts';

// What the form of Settings → Language and agents shows: the language of the app, the language of the agents, the
// default model with its effort, and whether new projects start in auto mode.
export interface LanguageAndAgentsForm {
  readonly appLanguage: Language;
  readonly agentLanguage: string;
  readonly model: ModelSelection;
  readonly isAutoModeOn: boolean;
}

export interface LanguageAndAgents {
  readonly appLanguage: WritableComputedRef<Language | undefined>;
  readonly agentLanguage: WritableComputedRef<string | undefined>;
  readonly model: WritableComputedRef<ModelSelection | undefined>;
  readonly isAutoModeOn: WritableComputedRef<boolean | undefined>;
  // The models the main process lists, or none until it lists them or when it cannot.
  readonly modelList: Readonly<Ref<ModelList>>;
  // That the last save was saved, or why it was not, until the next save ends.
  readonly status: Readonly<Ref<Text | null>>;
  readonly save: () => void;
}

// The settings of the form, each field following the saved settings until the user changes it, even when another
// screen or the main process changes them, such as an import from Claude Code. A field the user changed keeps the
// user's choice until it is saved. A save sends the five values the form shows; once it succeeds, the fields it saved
// follow the settings again, and a new language of the app reloads the window.
export function useLanguageAndAgents(): LanguageAndAgents {
  const settings = inject(SETTINGS_GATEWAY);
  if (!settings) throw new Error('The settings gateway is not provided: createRendererApp() provides it.');
  const agents = inject(AGENT_GATEWAY);
  if (!agents) throw new Error('The agents gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const windowLanguage = useLanguage();
  const { data } = useQuery(settingsQuery(settings));
  const { data: models } = useQuery(modelsQuery(agents));
  const modelList = computed(() => models.value ?? NO_MODELS);
  const changes = shallowRef<Partial<LanguageAndAgentsForm>>({});
  const status = shallowRef<Text | null>(null);

  // The language of the app is the one of the window: a new one reloads it.
  const saved = computed(
    (): LanguageAndAgentsForm | undefined =>
      data.value && {
        appLanguage: windowLanguage,
        agentLanguage: data.value.agentLanguage,
        model: { model: data.value.defaultModel, variant: data.value.defaultVariant },
        isAutoModeOn: data.value.defaultAutoMode,
      },
  );
  const form = computed(() => saved.value && { ...saved.value, ...changes.value });

  const { mutate } = useMutation<Settings, Error, LanguageAndAgentsForm>({
    mutationFn: (sent) => updateSettings({ queryClient, settings }, toSettingsChanges(sent, modelList.value)),
    onSuccess: (_, sent) => {
      if (sent.appLanguage !== windowLanguage) {
        window.location.reload();
        return;
      }
      changes.value = forgetSaved(changes.value, sent);
      status.value = text('settings.agents.saved');
    },
    onError: (error) => {
      status.value = describeError(error);
    },
  });

  return {
    appLanguage: field('appLanguage'),
    agentLanguage: field('agentLanguage'),
    model: field('model'),
    isAutoModeOn: field('isAutoModeOn'),
    modelList,
    status,
    save: () => {
      if (form.value) mutate(form.value);
    },
  };

  function field<Key extends keyof LanguageAndAgentsForm>(key: Key): WritableComputedRef<LanguageAndAgentsForm[Key] | undefined> {
    return computed({
      get: () => form.value?.[key],
      set: (value) => {
        if (value !== undefined) changes.value = { ...changes.value, [key]: value };
      },
    });
  }
}

// The settings a save sends: the model without an effort its listed model does not offer, as the form shows it.
function toSettingsChanges(form: LanguageAndAgentsForm, modelList: ModelList): SettingsChanges {
  const { model, variant } = describeModelChoices(form.model, modelList).selection;
  return {
    appLanguage: form.appLanguage,
    agentLanguage: form.agentLanguage,
    defaultAutoMode: form.isAutoModeOn,
    defaultModel: model,
    defaultVariant: variant,
  };
}

// Whether a change of each field is what a save sent, by value: a model picked again while the save ran, with the
// effort it sent, was saved. Typed over every field, so that a new field of the form needs its own comparison.
type SentComparisons = {
  [Key in keyof LanguageAndAgentsForm]: (change: LanguageAndAgentsForm[Key], sent: LanguageAndAgentsForm[Key]) => boolean;
};
const IS_SENT: SentComparisons = {
  appLanguage: (change, sent) => change === sent,
  agentLanguage: (change, sent) => change === sent,
  model: (change, sent) => change.model === sent.model && change.variant === sent.variant,
  isAutoModeOn: (change, sent) => change === sent,
};

// The changes the user made while the save ran stay; those it saved go, so that their fields follow the settings.
function forgetSaved(changes: Partial<LanguageAndAgentsForm>, sent: LanguageAndAgentsForm): Partial<LanguageAndAgentsForm> {
  return Object.fromEntries(
    Object.entries(changes).filter(([name]) => {
      const key = name as keyof LanguageAndAgentsForm;
      return !isSent(key, changes[key], sent[key]);
    }),
  );
}

function isSent<Key extends keyof LanguageAndAgentsForm>(
  key: Key,
  change: LanguageAndAgentsForm[Key] | undefined,
  sent: LanguageAndAgentsForm[Key],
): boolean {
  return change !== undefined && IS_SENT[key](change, sent);
}
