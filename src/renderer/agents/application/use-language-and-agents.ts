import { type Ref, type WritableComputedRef, computed } from 'vue';
import { type SentComparisons, useSettingsForm } from '#renderer/settings/index.ts';
import { useLanguage } from '#renderer/shared/i18n/index.ts';
import type { ModelList, SettingsChanges } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { type ModelSelection, describeModelChoices } from '../domain/model-choices.ts';
import { useModelList } from './use-model-list.ts';

// What the form of Settings → Language and agents shows: the language of the app, the language of the agents, the
// default model with its effort, whether new projects start in auto mode, and whether the agents keep their steps.
export interface LanguageAndAgentsForm {
  readonly appLanguage: Language;
  readonly agentLanguage: string;
  readonly model: ModelSelection;
  readonly quickPromptAgent: ModelSelection | null;
  readonly isQuickPromptAutoModeOn: boolean;
  readonly isAutoModeOn: boolean;
  readonly areStepsShown: boolean;
}

export interface LanguageAndAgents {
  readonly appLanguage: WritableComputedRef<Language | undefined>;
  readonly agentLanguage: WritableComputedRef<string | undefined>;
  readonly model: WritableComputedRef<ModelSelection | undefined>;
  readonly quickPromptAgent: WritableComputedRef<ModelSelection | null | undefined>;
  readonly isQuickPromptAutoModeOn: WritableComputedRef<boolean | undefined>;
  readonly isAutoModeOn: WritableComputedRef<boolean | undefined>;
  readonly areStepsShown: WritableComputedRef<boolean | undefined>;
  // The models the main process lists, or none until it lists them or when it cannot.
  readonly modelList: Readonly<Ref<ModelList>>;
  readonly quickPromptModelList: Readonly<Ref<ModelList>>;
  // That the last save was saved, or why it was not, until the next save ends.
  readonly status: Readonly<Ref<Text | null>>;
  readonly save: () => void;
}

// The settings of the form, by the rule of the forms of Settings (useSettingsForm()): each field follows the settings,
// even when another screen or the main process changes them, such as an import from Claude Code, until the user
// changes it, and keeps the user's choice until it is saved. A save sends the values the form shows; once it
// succeeds, the fields it saved follow the settings again, and a new language of the app reloads the window.
export function useLanguageAndAgents(): LanguageAndAgents {
  const windowLanguage = useLanguage();
  const modelList = useModelList();
  const { field, lastSave, save } = useSettingsForm<LanguageAndAgentsForm>({
    // The language of the app is the one of the window: a new one reloads it.
    read: (settings) => ({
      appLanguage: windowLanguage,
      agentLanguage: settings.agentLanguage,
      model: { model: settings.defaultModel, variant: settings.defaultVariant },
      quickPromptAgent: settings.quickPromptAgent,
      isQuickPromptAutoModeOn: settings.quickPromptAutoMode,
      isAutoModeOn: settings.defaultAutoMode,
      areStepsShown: settings.areAgentStepsShown,
    }),
    toChanges: (form) => toSettingsChanges(form, modelList.value, quickPromptModelList.value),
    isSent: IS_SENT,
    onSaved: (sent) => {
      if (sent.appLanguage === windowLanguage) return false;
      window.location.reload();
      return true;
    },
  });

  const quickPromptAgent = field('quickPromptAgent');
  const quickPromptModelList = useModelList('quick-prompt', () => Boolean(quickPromptAgent.value));
  return {
    appLanguage: field('appLanguage'),
    agentLanguage: field('agentLanguage'),
    model: field('model'),
    quickPromptAgent,
    isQuickPromptAutoModeOn: field('isQuickPromptAutoModeOn'),
    isAutoModeOn: field('isAutoModeOn'),
    areStepsShown: field('areStepsShown'),
    modelList,
    quickPromptModelList,
    status: computed(
      () => lastSave.value && (lastSave.value.isSaved ? text('settings.agents.saved') : describeError(lastSave.value.error)),
    ),
    save,
  };
}

// The settings a save sends: the model without an effort its listed model does not offer, as the form shows it.
function toSettingsChanges(form: LanguageAndAgentsForm, modelList: ModelList, quickPromptModelList: ModelList): SettingsChanges {
  const { model, variant } = describeModelChoices(form.model, modelList).selection;
  return {
    appLanguage: form.appLanguage,
    agentLanguage: form.agentLanguage,
    defaultAutoMode: form.isAutoModeOn,
    areAgentStepsShown: form.areStepsShown,
    defaultModel: model,
    defaultVariant: variant,
    quickPromptAgent: form.quickPromptAgent && describeModelChoices(form.quickPromptAgent, quickPromptModelList).selection,
    quickPromptAutoMode: form.isQuickPromptAutoModeOn,
  };
}

// A model picked again while the save ran, with the effort it sent, was saved.
const IS_SENT: SentComparisons<LanguageAndAgentsForm> = {
  appLanguage: (change, sent) => change === sent,
  agentLanguage: (change, sent) => change === sent,
  model: (change, sent) => change.model === sent.model && change.variant === sent.variant,
  quickPromptAgent: (change, sent) => change?.model === sent?.model && change?.variant === sent?.variant,
  isQuickPromptAutoModeOn: (change, sent) => change === sent,
  isAutoModeOn: (change, sent) => change === sent,
  areStepsShown: (change, sent) => change === sent,
};
