<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import {
  BaseButton,
  BaseCheckbox,
  BaseField,
  BaseFieldset,
  BaseFormActions,
  BaseSelect,
  BaseStatusMessage,
  type SelectOption,
} from '#renderer/shared/ui/index.ts';
import type { ModelList } from '#shared/contract';
import { LANGUAGES, type Language, isLanguage } from '#shared/i18n/languages.ts';
import { type MessageKey, type Text, text } from '#shared/i18n/text.ts';
import type { ModelSelection } from '../../domain/model-choices.ts';
import ModelPicker from '../ModelPicker.vue';

// Settings → Language and agents: the language of the app, the language the agents write in, the model and effort new
// projects start with, whether they start in auto mode, and whether the agents keep their steps, saved together, with what the last save
// did.
const { modelList, quickPromptModelList, status } = defineProps<{
  modelList: ModelList;
  quickPromptModelList: ModelList;
  status: Text | null;
}>();
const emit = defineEmits<{ save: [] }>();
const appLanguage = defineModel<Language>('appLanguage', { required: true });
const agentLanguage = defineModel<string>('agentLanguage', { required: true });
const model = defineModel<ModelSelection>('model', { required: true });
const quickPromptAgent = defineModel<ModelSelection | null>('quickPromptAgent', { required: true });
const isQuickPromptAutoModeOn = defineModel<boolean>('isQuickPromptAutoModeOn', { required: true });
const isAutoModeOn = defineModel<boolean>('isAutoModeOn', { required: true });
const areStepsShown = defineModel<boolean>('areStepsShown', { required: true });

const AGENT_LANGUAGES: ReadonlyArray<{ value: string; label: MessageKey }> = [
  { value: 'English', label: 'settings.agents.english' },
  { value: 'French', label: 'settings.agents.french' },
  { value: 'Spanish', label: 'settings.agents.spanish' },
  { value: 'German', label: 'settings.agents.german' },
  { value: 'Italian', label: 'settings.agents.italian' },
  { value: 'Portuguese', label: 'settings.agents.portuguese' },
  { value: 'Dutch', label: 'settings.agents.dutch' },
];
const APP_LANGUAGE_OPTIONS: ReadonlyArray<SelectOption<string>> = LANGUAGES.map(({ code, label }) => ({ value: code, label }));
const AGENT_LANGUAGE_OPTIONS: ReadonlyArray<SelectOption<string>> = [
  { value: '', label: text('settings.agents.sameAsMessages') },
  ...AGENT_LANGUAGES.map(({ value, label }) => ({ value, label: text(label) })),
];

function chooseAppLanguage(value: string): void {
  if (isLanguage(value)) appLanguage.value = value;
}
</script>

<template>
  <div class="settings-section">
    <h2 class="settings-section-title"><AppText :text="text('settings.agents.title')" /></h2>
    <form class="settings-form" @submit.prevent="emit('save')">
      <BaseField :label="text('settings.agents.appLanguage')" :hint="text('settings.agents.appLanguageHint')">
        <BaseSelect :model-value="appLanguage" :options="APP_LANGUAGE_OPTIONS" is-narrow @update:model-value="chooseAppLanguage" />
      </BaseField>
      <BaseField :label="text('settings.agents.agentLanguage')" :hint="text('settings.agents.agentLanguageHint')">
        <BaseSelect v-model="agentLanguage" :options="AGENT_LANGUAGE_OPTIONS" is-narrow />
      </BaseField>
      <BaseFieldset :legend="text('settings.agents.defaultModel')" :hint="text('settings.agents.defaultModelHint')">
        <ModelPicker v-model="model" :model-list="modelList" />
      </BaseFieldset>
      <BaseCheckbox v-model="isAutoModeOn" :label="text('settings.agents.autoMode')" :hint="text('settings.agents.autoModeHint')" />
      <BaseCheckbox v-model="areStepsShown" :label="text('settings.agents.steps')" :hint="text('settings.agents.stepsHint')" />
      <BaseFieldset :legend="text('quickPrompts.defaults')">
        <BaseCheckbox
          :model-value="quickPromptAgent === null"
          :label="text('quickPrompts.defaultsInherit')"
          @update:model-value="quickPromptAgent = $event ? null : model"
        />
        <ModelPicker v-if="quickPromptAgent" v-model="quickPromptAgent" :model-list="quickPromptModelList" />
        <BaseCheckbox v-model="isQuickPromptAutoModeOn" :label="text('quickPrompts.defaultAutoMode')" />
      </BaseFieldset>
      <BaseFormActions>
        <BaseButton :label="text('common.save')" variant="primary" size="regular" type="submit" />
        <BaseStatusMessage :message="status" is-small />
      </BaseFormActions>
    </form>
  </div>
</template>
