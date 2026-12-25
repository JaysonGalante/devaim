<script setup lang="ts">
import { useTemplateRef } from 'vue';
import {
  type DocumentEditorHandle,
  DocumentEditorView,
  useDocument,
  useDocumentImages,
  useDocumentMode,
} from '#renderer/projects/index.ts';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseErrorMessage } from '#renderer/shared/ui/index.ts';
import { type MarkdownPlaceHandle, MarkdownView } from '#renderer/shared/widgets/index.ts';
import type { PageNode } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { rawText, text } from '#shared/i18n/text.ts';
import { PAGES_FOLDER, buildPageFileName } from '../domain/page-copies.ts';
import PageActions from './PageActions.vue';
import type { OpenPageHandle } from './handles.ts';

// The copy of a Confluence page, to read or to edit. A push and a discard start from the page to read: the user sees it
// behind the question of devaim, and stays on it. When the page leaves Confluence, the text that the user edits stays on
// screen: the next sync deletes its file. A screen gives it a key, as it holds the same page until it goes.
const { projectId, page, isGone, isShown, isBusy } = defineProps<{
  projectId: string;
  page: PageNode;
  // Whether the page is no longer among those copied from Confluence.
  isGone: boolean;
  isShown: boolean;
  // Whether the pages are being synced, pushed or discarded.
  isBusy: boolean;
}>();
const emit = defineEmits<{ push: [pageId: string]; discard: [pageId: string] }>();

const fileName = buildPageFileName(page.id);
const { markdown, error, failures, readAt, openLink } = useDocument(projectId, fileName, () => isShown);
const findImageUrl = useDocumentImages(projectId, PAGES_FOLDER);
const pageToRead = useTemplateRef<MarkdownPlaceHandle>('pageToRead');
const editor = useTemplateRef<DocumentEditorHandle>('editor');
const { isEditing, edit, showPlaceInEditor, showPage } = useDocumentMode(projectId, fileName, {
  page: () => pageToRead.value,
  editor: () => editor.value,
});

// The images go to Confluence with the push in part 5 of #295.
const refuseImage = () => Promise.reject(new UserFacingError('errors.confluence.imageNotAdded'));

async function push(): Promise<void> {
  if (await showPage()) emit('push', page.id);
}

async function discard(): Promise<void> {
  if (await showPage()) emit('discard', page.id);
}

defineExpose({ showPage } satisfies OpenPageHandle);
</script>

<template>
  <p v-if="isGone && !isEditing" class="muted"><AppText :text="text('dri.confluencePages.pageGone')" /></p>
  <div v-else class="page-pane">
    <BaseErrorMessage v-if="isGone" :error="text('dri.confluencePages.pageGoneWhileEdited')" />
    <PageActions
      v-else
      :local-state="page.localState ?? 'synced'"
      :is-editing="isEditing"
      :is-busy="isBusy"
      @edit="edit"
      @done="showPage"
      @push="push"
      @discard="discard"
      @open="openLink(page.url)"
    />
    <DocumentEditorView
      v-if="isEditing"
      ref="editor"
      :project-id="projectId"
      :file-name="fileName"
      :is-shown="isShown"
      :label="rawText(page.title)"
      :placeholder="text('dri.confluencePages.editorPlaceholder')"
      :resolve-image-url="(source) => findImageUrl(source) ?? ''"
      :store-image="refuseImage"
      @ready="showPlaceInEditor"
    />
    <template v-else>
      <BaseErrorMessage :key="failures" :error="error" />
      <div class="page-reader-scroll" role="region" tabindex="0" :aria-label="page.title">
        <p v-if="markdown === null" class="muted"><AppText :text="text('dri.confluencePages.pageNotCopied')" /></p>
        <MarkdownView
          v-else-if="markdown !== undefined"
          ref="pageToRead"
          :markdown="markdown"
          :resolve-image-url="findImageUrl"
          :image-version="readAt"
          @open-link="openLink"
        />
      </div>
    </template>
  </div>
</template>
