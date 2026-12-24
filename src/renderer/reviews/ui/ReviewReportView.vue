<script setup lang="ts">
import { ReadableDocument, useDocument } from '#renderer/projects/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { useReportImages } from '../application/use-report-images.ts';

// The report of a review of a project, as the agent writes it. That of the functional review has a view of its own.
const { projectId, reviewId, title, isShown } = defineProps<{ projectId: string; reviewId: string; title: Text; isShown: boolean }>();

const { markdown, error, failures, readAt, openLink } = useDocument(projectId, `reviews/${reviewId}.md`, () => isShown);
const { findImageUrl } = useReportImages(projectId);
</script>

<template>
  <ReadableDocument
    :title="title"
    :markdown="markdown"
    :empty-text="text('review.report.noReportYet')"
    :error="error"
    :failures="failures"
    :read-at="readAt"
    :resolve-image-url="findImageUrl"
    @open-link="openLink"
  />
</template>
