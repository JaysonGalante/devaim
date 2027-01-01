<script setup lang="ts">
import { useLanguageAndAgents } from '../../application/use-language-and-agents.ts';
import LanguageAndAgentsSection from './LanguageAndAgentsSection.vue';

// Settings → Language and agents, once the settings are read: the window reads them as it starts.
const {
  appLanguage,
  agentLanguage,
  model,
  quickPromptAgent,
  isQuickPromptAutoModeOn,
  isAutoModeOn,
  areStepsShown,
  modelList,
  quickPromptModelList,
  status,
  save,
} = useLanguageAndAgents();
</script>

<template>
  <LanguageAndAgentsSection
    v-if="
      appLanguage !== undefined &&
      agentLanguage !== undefined &&
      model !== undefined &&
      quickPromptAgent !== undefined &&
      isQuickPromptAutoModeOn !== undefined &&
      isAutoModeOn !== undefined &&
      areStepsShown !== undefined
    "
    v-model:app-language="appLanguage"
    v-model:agent-language="agentLanguage"
    v-model:model="model"
    v-model:quick-prompt-agent="quickPromptAgent"
    v-model:is-quick-prompt-auto-mode-on="isQuickPromptAutoModeOn"
    v-model:is-auto-mode-on="isAutoModeOn"
    v-model:are-steps-shown="areStepsShown"
    :model-list="modelList"
    :quick-prompt-model-list="quickPromptModelList"
    :status="status"
    @save="save"
  />
</template>
