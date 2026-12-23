<script setup lang="ts">
import { useTemplateRef, watch } from 'vue';
import { rawText, text } from '#shared/i18n/text.ts';
import { useDocumentEditor } from '../application/use-document-editor.ts';
import { useDocumentImages } from '../application/use-document.ts';
import { useInvestigationImages } from '../application/use-investigation-image.ts';
import EditableDocument from './EditableDocument.vue';
import type { EditableDocumentHandle } from './handles.ts';

// The Investigation tab of a bug project: the report that the user and the agent both write. The workspace mounts it the
// first time the tab shows, and keeps it until it closes.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();

const FILE_NAME = 'investigation.md';

const screen = useTemplateRef<EditableDocumentHandle>('screen');
const { markdown, status, agentVersion, loadAgentVersion, keepMine, markReady } = useDocumentEditor(projectId, FILE_NAME, {
  isShown: () => isShown,
  editor: () => screen.value,
});
const { addImage, error, failures, forgetError } = useInvestigationImages(projectId);
const findImageUrl = useDocumentImages(projectId);
// The agent can link an image it made elsewhere on the computer.
const resolveImageUrl = (source: string) => findImageUrl(source) ?? source;

// The user goes on writing: why an image was not added is no news any more.
watch(markdown, forgetError);

// The focus was on a button of the question, which is gone but when the version could not be read.
async function showAgentVersion(): Promise<void> {
  await loadAgentVersion();
  if (agentVersion.value === null) screen.value?.focus();
}

function keepUserVersion(): void {
  keepMine();
  screen.value?.focus();
}
</script>

<template>
  <EditableDocument
    ref="screen"
    v-model="markdown"
    :title="rawText(`.devaim/${FILE_NAME}`)"
    :label="text('projects.workspace.investigation')"
    :placeholder="text('projects.workspace.editorPlaceholder')"
    :status="status"
    :is-version-asked="agentVersion !== null"
    :error="error"
    :failures="failures"
    :resolve-image-url="resolveImageUrl"
    :upload-image="addImage"
    @load-agent-version="showAgentVersion"
    @keep-mine="keepUserVersion"
    @ready="markReady"
  />
</template>
