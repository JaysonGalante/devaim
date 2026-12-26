<script setup lang="ts">
import { BaseRefreshButton } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import { useDocument, useDocumentImages } from '../application/use-document.ts';
import { useIssueRefresh } from '../application/use-issue-refresh.ts';
import ReadableDocument from './ReadableDocument.vue';

// The Issue tab of a project: the issue as devaim saved it for the agent, which Refresh from source reads again. The
// workspace mounts it the first time the tab shows, and keeps it until it closes.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();

const { markdown, error, failures, readAt, readAgain, openLink } = useDocument(projectId, 'issue.md', () => isShown);
// The issue comes from the web: an image from elsewhere on the computer is refused.
const resolveImageUrl = useDocumentImages(projectId);
const { isRefreshing, error: refreshError, refresh } = useIssueRefresh(projectId, { onRefreshed: readAgain });
</script>

<template>
  <ReadableDocument
    :title="text('projects.workspace.issue')"
    :markdown="markdown"
    :empty-text="text('projects.workspace.noIssue')"
    :error="refreshError ?? error"
    :failures="failures"
    :read-at="readAt"
    :resolve-image-url="resolveImageUrl"
    @open-link="openLink"
  >
    <template #actions>
      <BaseRefreshButton :label="text('projects.workspace.refreshIssue')" :is-reading="isRefreshing" @click="refresh" />
    </template>
  </ReadableDocument>
</template>
