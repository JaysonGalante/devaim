<script setup lang="ts">
import { useLanguageAndAgents } from '../../application/use-language-and-agents.ts';
import LanguageAndAgentsSection from './LanguageAndAgentsSection.vue';

// Settings → Language and agents, once the settings are read: the window reads them as it starts.
const { appLanguage, agentLanguage, model, isAutoModeOn, modelList, status, save } = useLanguageAndAgents();
</script>

<template>
  <LanguageAndAgentsSection
    v-if="appLanguage !== undefined && agentLanguage !== undefined && model !== undefined && isAutoModeOn !== undefined"
    v-model:app-language="appLanguage"
    v-model:agent-language="agentLanguage"
    v-model:model="model"
    v-model:is-auto-mode-on="isAutoModeOn"
    :model-list="modelList"
    :status="status"
    @save="save"
  />
</template>
