<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import {
  type DocumentEditorHandle,
  DocumentEditorView,
  DocumentPage,
  useDocument,
  useDocumentMode,
  useProject,
} from '#renderer/projects/index.ts';
import { useText } from '#renderer/shared/i18n/index.ts';
import type { MarkdownPlaceHandle } from '#renderer/shared/widgets/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { useReportImages } from '../application/use-report-images.ts';
import { useReportPublication } from '../application/use-report-publication.ts';
import { REPORT_FILE } from '../domain/functional-review.ts';
import FunctionalReviewReport from './FunctionalReviewReport.vue';
import PublishReviewDialog from './PublishReviewDialog.vue';

// The report of the functional review of a project, to read, to edit and to publish on its GitHub issue.
const { projectId, title, isShown } = defineProps<{ projectId: string; title: Text; isShown: boolean }>();

const render = useText();
const project = useProject(projectId);
const { markdown, error: documentError, failures: documentFailures, readAt, openLink } = useDocument(projectId, REPORT_FILE, () => isShown);
const { findImageUrl, storeImage } = useReportImages(projectId);
const {
  publication,
  readAt: publicationReadAt,
  readAgain,
  isPublishing,
  publish,
  publishError,
  readError: publicationError,
  readFailures: publicationFailures,
} = useReportPublication(projectId, () => isShown);

const page = useTemplateRef<MarkdownPlaceHandle>('page');
const editor = useTemplateRef<DocumentEditorHandle>('editor');
const { isEditing, edit, showPlaceInEditor, showPage } = useDocumentMode(projectId, REPORT_FILE, {
  page: () => page.value,
  editor: () => editor.value,
});
const isAskedToPublish = shallowRef(false);

// The editor says itself why it cannot open.
const readError = computed(() => (isEditing.value ? null : documentError.value) ?? publicationError.value);

// The question would no longer say what is posted.
watch(publicationFailures, () => {
  isAskedToPublish.value = false;
});

// Asks from the page only. The editor can stay, and the user can go back to it while devaim reads where the report goes.
async function askToPublish(): Promise<void> {
  if (!(await showPage())) return;
  const canPublish = await readAgain();
  isAskedToPublish.value = canPublish && !isEditing.value;
}

// Each click would post a comment: the second one of a double click comes once the question is gone.
function confirmPublication(): void {
  if (!isAskedToPublish.value) return;
  isAskedToPublish.value = false;
  publish();
}
</script>

<template>
  <FunctionalReviewReport
    :title="title"
    :is-editing="isEditing"
    :has-report="typeof markdown === 'string'"
    :is-publishable="project?.issue.source === 'github'"
    :is-publishing="isPublishing"
    :comment="publication?.comment ?? null"
    :read-at="publicationReadAt"
    :publish-error="publishError"
    :read-error="readError"
    :read-failures="publicationFailures + documentFailures"
    @edit="edit"
    @preview="showPage"
    @publish="askToPublish"
  >
    <DocumentEditorView
      v-if="isEditing"
      ref="editor"
      :project-id="projectId"
      :file-name="REPORT_FILE"
      :is-shown="isShown"
      :label="title"
      :placeholder="text('review.report.editorPlaceholder')"
      :resolve-image-url="(source) => findImageUrl(source) ?? ''"
      :store-image="storeImage"
      @ready="showPlaceInEditor"
    />
    <DocumentPage
      v-else
      ref="page"
      role="region"
      tabindex="0"
      :aria-label="render(title)"
      :markdown="markdown"
      :empty-text="text('review.report.noReportYet')"
      :read-at="readAt"
      :resolve-image-url="findImageUrl"
      @open-link="openLink"
    />
  </FunctionalReviewReport>
  <PublishReviewDialog
    v-if="isAskedToPublish && publication"
    :publication="publication"
    @publish="confirmPublication"
    @close="isAskedToPublish = false"
  />
</template>
