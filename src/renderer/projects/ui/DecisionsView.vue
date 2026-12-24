<script setup lang="ts">
import { text } from '#shared/i18n/text.ts';
import { useDocument, useDocumentImages } from '../application/use-document.ts';
import ReadableDocument from './ReadableDocument.vue';

// The Decisions tab of a project: what the user settled with the agent before it planned, as the agent writes it. The
// workspace mounts it the first time the tab shows, and keeps it until it closes.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();

const { markdown, error, failures, readAt, openLink } = useDocument(projectId, 'decisions.md', () => isShown);
const findImageUrl = useDocumentImages(projectId);
// The agent can link an image it made elsewhere on the computer.
const resolveImageUrl = (source: string) => findImageUrl(source) ?? source;
</script>

<template>
  <ReadableDocument
    :title="text('projects.workspace.decisionsTitle')"
    :markdown="markdown"
    :empty-text="text('projects.workspace.noDecisionYet')"
    :error="error"
    :failures="failures"
    :read-at="readAt"
    :resolve-image-url="resolveImageUrl"
    @open-link="openLink"
  />
</template>
