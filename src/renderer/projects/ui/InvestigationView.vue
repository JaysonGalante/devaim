<script setup lang="ts">
import { text } from '#shared/i18n/text.ts';
import { useDocumentImages } from '../application/use-document.ts';
import { useInvestigationImageStore } from '../application/use-investigation-image.ts';
import DocumentEditorView from './DocumentEditorView.vue';

// The Investigation tab of a bug project: the report that the user and the agent both write. The workspace mounts it the
// first time the tab shows, and keeps it until it closes.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();

const storeImage = useInvestigationImageStore(projectId);
const findImageUrl = useDocumentImages(projectId);
// The agent can link an image it made elsewhere on the computer.
const resolveImageUrl = (source: string) => findImageUrl(source) ?? source;
</script>

<template>
  <DocumentEditorView
    :project-id="projectId"
    file-name="investigation.md"
    :is-shown="isShown"
    :label="text('projects.workspace.investigation')"
    :placeholder="text('projects.workspace.editorPlaceholder')"
    :resolve-image-url="resolveImageUrl"
    :store-image="storeImage"
  />
</template>
