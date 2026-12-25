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
// modelsChange reports a download done, a deletion and a change of the switch: the screens of the old window that list
// the models apart from the cache (the model pickers of the new-project dialog and the workspace) list them again.
const emit = defineEmits<{ modelsChange: [] }>();

// How long Ollama takes to answer once started, before the status is read again.
const START_CHECK_DELAY_MS = 2500;

const { status, downloads, error, failures, announcement, announcements, download, cancel, deleteModel, readAgain } = useLocalModels();
const {
  isOn,
  shownIsOn,
  isSaving,
  error: switchError,
  change,
} = useProviderSwitch(OLLAMA_PROVIDER_ID, {
  onSaved: () => {
    emit('modelsChange');
  },
});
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
  else if (outcome === 'downloaded') emit('modelsChange');
}

async function deleteLocalModel(model: string): Promise<void> {
  if (await deleteModel(model)) emit('modelsChange');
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
    @delete="deleteLocalModel"
    @install="installOllama"
    @start="startOllama"
  >
    <template #terminal>
      <InlineTerminalView ref="terminal" @exit="readAgain" />
    </template>
  </LocalModelsSection>
</template>
