<script setup lang="ts">
import { onUnmounted, ref, useTemplateRef } from 'vue';
import { type InlineTerminalHandle, InlineTerminalView } from '#renderer/terminals/index.ts';
import { text } from '#shared/i18n/text.ts';
import { useLocalModels } from '../../application/use-local-models.ts';
import { useProviderSwitch } from '../../application/use-provider-switch.ts';
import { OLLAMA_PROVIDER_ID } from '../../domain/local-models.ts';
import type { LocalModelsSectionHandle } from './handles.ts';
import LocalModelsSection from './LocalModelsSection.vue';

// Settings → Local models, on Ollama and the models on this computer, which the settings view reads again each time it
// shows the section, the downloads, and the switch of Ollama, which the settings hold. The terminal runs the install of
// Ollama and Ollama itself; each end of a program, and a moment after Ollama starts, reads the status again.

// How long Ollama takes to answer once started, before the status is read again.
const START_CHECK_DELAY_MS = 2500;

const { status, downloads, error, failures, announcement, announcements, download, cancel, deleteModel, readAgain } = useLocalModels();
const { isOn, shownIsOn, isSaving, error: switchError, change } = useProviderSwitch(OLLAMA_PROVIDER_ID);
const name = ref('');
const section = useTemplateRef<LocalModelsSectionHandle>('section');
const terminal = useTemplateRef<InlineTerminalHandle>('terminal');
const checks = new Set<ReturnType<typeof setTimeout>>();

onUnmounted(() => {
  for (const check of checks) clearTimeout(check);
});

async function startDownload(typed: string): Promise<void> {
  const outcome = await download(typed);
  if (outcome === 'alreadyDownloading') section.value?.focusCancel(typed.trim());
  else if (outcome === 'cancelled') section.value?.focusName();
}

function installOllama(): void {
  void terminal.value?.run('ollama-install', text('settings.localModels.installing'));
}

function startOllama(): void {
  void terminal.value?.run('ollama-serve', text('settings.localModels.ollamaStarted'));
  const check = setTimeout(() => {
    checks.delete(check);
    readAgain();
  }, START_CHECK_DELAY_MS);
  checks.add(check);
}
</script>

<template>
  <LocalModelsSection
    v-if="isOn !== undefined && shownIsOn !== undefined"
    ref="section"
    v-model:name="name"
    :ollama-switch="shownIsOn"
    :status="status"
    :is-ollama-on="isOn"
    :is-switch-saving="isSaving"
    :switch-error="switchError"
    :downloads="downloads"
    :error="error"
    :failures="failures"
    :announcement="announcement"
    :announcements="announcements"
    @update:ollama-switch="change"
    @download="startDownload"
    @cancel="cancel"
    @delete="deleteModel"
    @install="installOllama"
    @start="startOllama"
  >
    <template #terminal>
      <InlineTerminalView ref="terminal" @exit="readAgain" />
    </template>
  </LocalModelsSection>
</template>
