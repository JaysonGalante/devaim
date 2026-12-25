<script setup lang="ts">
import { computed, onBeforeUpdate, onUpdated, useTemplateRef } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import {
  BaseButton,
  BaseCard,
  BaseErrorMessage,
  BaseField,
  BaseHint,
  BasePill,
  BasePillButton,
  BaseStatusMessage,
  BaseTextInput,
  type ButtonHandle,
  type TextInputHandle,
} from '#renderer/shared/ui/index.ts';
import type { OllamaStatus } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { type Download, SUGGESTED_MODELS, describeModelDetails, describeOllama } from '../../domain/local-models.ts';
import type { LocalModelsSectionHandle } from './handles.ts';
import ProviderSwitch from '../ProviderSwitch.vue';

// Settings → Local models: the Ollama card, with its switch and why the switch was not saved under it, the card to
// download a model, with the downloads, and the models on this computer, then the terminal of the programs the section
// runs, from the terminal slot. Before the status of Ollama is read, the Ollama card and the models show nothing.
// When a download leaves, or loses its Cancel, while it holds the focus, the field of the model takes the focus.
const { status, isOllamaOn, isSwitchSaving, switchError, downloads, error, failures, announcement, announcements } = defineProps<{
  status: OllamaStatus | undefined;
  // Whether Ollama is on, as saved: its Off pill, and whether it can be installed or started.
  isOllamaOn: boolean;
  isSwitchSaving: boolean;
  switchError: Error | null;
  downloads: readonly Download[];
  error: unknown;
  failures: number;
  announcement: Text | null;
  announcements: number;
}>();
const emit = defineEmits<{
  download: [name: string];
  cancel: [name: string];
  delete: [name: string];
  install: [];
  start: [];
}>();
defineSlots<{ terminal?(): unknown }>();
// What the switch shows, and the model to download as typed.
const ollamaSwitch = defineModel<boolean>('ollamaSwitch', { required: true });
const name = defineModel<string>('name', { required: true });

// The name of the program, and an example of a model name, the same in every language.
const OLLAMA = 'Ollama';
const NAME_EXAMPLE = 'qwen3-coder:30b';

const render = useText();
const ollama = computed(() => (status === undefined ? null : describeOllama(status)));
const hasModels = computed(() => status !== undefined && status.isRunning && status.models.length > 0);
const nameInput = useTemplateRef<TextInputHandle>('nameInput');
const downloadList = useTemplateRef<HTMLElement>('downloadList');
const cancelButtons = new Map<number, ButtonHandle>();
let focusedDownload: Element | null = null;

function keepCancelButton(id: number, handle: unknown): void {
  if (handle === null) cancelButtons.delete(id);
  else cancelButtons.set(id, handle as ButtonHandle);
}

onBeforeUpdate(() => {
  const focused = document.activeElement;
  focusedDownload = focused !== null && downloadList.value?.contains(focused) ? focused : null;
});

onUpdated(() => {
  if (focusedDownload !== null && !focusedDownload.isConnected) nameInput.value?.focus();
  focusedDownload = null;
});

defineExpose({
  focusName: () => {
    nameInput.value?.focus();
  },
  focusCancel: (downloadName) => {
    const running = downloads.find((download) => download.name === downloadName && download.isRunning);
    if (running) cancelButtons.get(running.id)?.focus();
  },
} satisfies LocalModelsSectionHandle);
</script>

<template>
  <div class="settings-section">
    <h2 class="settings-section-title"><AppText :text="text('settings.localModels.title')" /></h2>
    <p class="muted"><AppText :text="text('settings.localModels.description')" /></p>
    <div>
      <BaseCard v-if="ollama !== null" :title="OLLAMA">
        <template #actions>
          <BasePill :label="ollama.pill" :tone="ollama.isRunning ? 'success' : 'neutral'" />
          <BasePill v-if="!isOllamaOn" :label="text('settings.providers.off')" tone="neutral" />
          <BaseButton
            v-if="ollama.action === 'install'"
            :label="text('settings.localModels.installOllama')"
            :disabled="!isOllamaOn"
            @click="emit('install')"
          />
          <BaseButton
            v-else-if="ollama.action === 'start'"
            :label="text('settings.localModels.startOllama')"
            :disabled="!isOllamaOn"
            @click="emit('start')"
          />
          <ProviderSwitch v-model="ollamaSwitch" :provider="OLLAMA" :is-saving="isSwitchSaving" />
        </template>
        <BaseHint :message="ollama.hint" />
      </BaseCard>
    </div>
    <BaseErrorMessage :error="switchError" />
    <BaseCard :title="text('settings.localModels.downloadTitle')">
      <form @submit.prevent="emit('download', name)">
        <BaseField :label="text('settings.localModels.modelToDownload')">
          <div class="input-row">
            <BaseTextInput ref="nameInput" v-model="name" :placeholder="NAME_EXAMPLE" autocomplete="off" spellcheck="false" />
            <BaseButton :label="text('settings.localModels.download')" variant="primary" size="regular" type="submit" />
          </div>
        </BaseField>
      </form>
      <div class="label-row">
        <BasePillButton v-for="suggested in SUGGESTED_MODELS" :key="suggested" :label="suggested" @click="name = suggested" />
      </div>
      <BaseHint :message="text('settings.localModels.modelHint')" />
      <BaseErrorMessage :key="failures" :error="error" />
      <BaseStatusMessage :message="announcement" :announcement="announcements" is-visually-hidden />
      <div ref="downloadList" class="download-list">
        <div
          v-for="download in downloads"
          :key="download.id"
          class="download-row"
          role="group"
          :aria-label="render(text('settings.localModels.downloadLabel', { name: download.name }))"
        >
          <div class="download-header">
            <span class="mono model-name"><AppText :text="download.name" /></span>
            <span class="muted download-status"><AppText :text="download.progress" /></span>
            <BaseButton
              v-if="download.isRunning"
              :ref="(handle) => keepCancelButton(download.id, handle)"
              :label="text('common.cancel')"
              variant="quiet"
              :aria-label="text('settings.localModels.cancelDownload', { name: download.name })"
              @click="emit('cancel', download.name)"
            />
          </div>
          <div
            class="meter"
            role="progressbar"
            :aria-label="render(text('settings.localModels.downloadLabel', { name: download.name }))"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="download.percent ?? undefined"
          >
            <div class="meter-fill tone-accent" :style="download.width === null ? undefined : { width: `${download.width}%` }" />
          </div>
        </div>
      </div>
    </BaseCard>
    <BaseCard :title="text('settings.localModels.installedModels')">
      <div
        v-if="status !== undefined && hasModels"
        class="model-list"
        role="list"
        :aria-label="render(text('settings.localModels.installedModels'))"
      >
        <div v-for="model in status.models" :key="model.name" class="model-row" role="listitem">
          <span class="mono model-name"><AppText :text="model.name" /></span>
          <span class="muted"><AppText :text="describeModelDetails(model)" /></span>
          <BaseButton :label="text('common.delete')" variant="danger-quiet" @click="emit('delete', model.name)" />
        </div>
      </div>
      <div v-else class="model-list">
        <template v-if="status !== undefined">
          <p v-if="!status.isRunning" class="muted"><AppText :text="text('settings.localModels.startOllamaToList')" /></p>
          <p v-else class="muted"><AppText :text="text('settings.localModels.empty')" /></p>
        </template>
      </div>
    </BaseCard>
    <slot name="terminal" />
  </div>
</template>
