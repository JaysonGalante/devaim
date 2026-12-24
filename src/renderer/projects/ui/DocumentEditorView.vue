<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue';
import { type Text, rawText } from '#shared/i18n/text.ts';
import { type StoreImage, useAddedImages } from '../application/use-added-images.ts';
import { useDocumentEditor } from '../application/use-document-editor.ts';
import EditableDocument from './EditableDocument.vue';
import type { DocumentEditorHandle, EditableDocumentHandle } from './handles.ts';

// The editor of a Markdown file of the .devaim folder of a project, such as its investigation, which the user and the
// agent both write.
const { projectId, fileName, isShown, label, placeholder, resolveImageUrl, storeImage } = defineProps<{
  projectId: string;
  fileName: string;
  isShown: boolean;
  // The name of the text box.
  label: Text;
  placeholder: Text;
  resolveImageUrl: (source: string) => string;
  storeImage: StoreImage;
}>();
const emit = defineEmits<{ ready: [] }>();

const screen = useTemplateRef<EditableDocumentHandle>('screen');
const { markdown, status, agentVersion, loadAgentVersion, keepMine, markReady, saveNow, refusal, refusals } = useDocumentEditor(
  projectId,
  fileName,
  { isShown: () => isShown, editor: () => screen.value },
);
const { addImage, error: imageError, failures: imageFailures, forgetError } = useAddedImages((image) => storeImage(image));
const error = computed(() => refusal.value ?? imageError.value);

// The user goes on writing: why an image was not added is no news any more.
watch(markdown, forgetError);

function showEditor(): void {
  markReady();
  emit('ready');
}

// The focus was on a button of the question, which is gone but when the version could not be read.
async function showAgentVersion(): Promise<void> {
  await loadAgentVersion();
  if (agentVersion.value === null) screen.value?.focus();
}

function keepUserVersion(): void {
  keepMine();
  screen.value?.focus();
}

defineExpose({
  saveNow,
  readPlace: () => screen.value?.readPlace() ?? null,
  showPlace: (place) => screen.value?.showPlace(place),
} satisfies DocumentEditorHandle);
</script>

<template>
  <EditableDocument
    ref="screen"
    v-model="markdown"
    :title="rawText(`.devaim/${fileName}`)"
    :label="label"
    :placeholder="placeholder"
    :status="status"
    :is-version-asked="agentVersion !== null"
    :error="error"
    :failures="refusals + imageFailures"
    :resolve-image-url="resolveImageUrl"
    :upload-image="addImage"
    @load-agent-version="showAgentVersion"
    @keep-mine="keepUserVersion"
    @ready="showEditor"
  />
</template>
