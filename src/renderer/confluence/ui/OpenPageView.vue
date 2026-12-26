<script setup lang="ts">
import { computed, onBeforeUpdate, onUpdated, useTemplateRef } from 'vue';
import {
  type DocumentEditorHandle,
  DocumentEditorView,
  useDocument,
  useDocumentImages,
  useDocumentMode,
} from '#renderer/projects/index.ts';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseBanner, BaseErrorMessage } from '#renderer/shared/ui/index.ts';
import { type MarkdownPlaceHandle, MarkdownView } from '#renderer/shared/widgets/index.ts';
import type { PageNode } from '#shared/contract';
import { rawText, text } from '#shared/i18n/text.ts';
import { usePageImageStore } from '../application/use-page-image.ts';
import { PAGES_FOLDER, buildPageFileName } from '../domain/page-copies.ts';
import PageActions from './PageActions.vue';
import type { OpenPageHandle } from './handles.ts';

// The copy of a Confluence page, to read or to edit. A push and a discard start from the page to read: the user sees it
// behind the question of devaim, and stays on it. When the page leaves Confluence before the user changes it, its text stays
// in the editor. The next sync lists the page again if the user changes it there. A screen gives it a key, as it holds the
// same page until it goes.
const { projectId, page, isGone, isShown, isBusy } = defineProps<{
  projectId: string;
  page: PageNode;
  // Whether the page is no longer in the list. A page that left Confluence with local changes still is.
  isGone: boolean;
  isShown: boolean;
  // Whether the pages are being synced, pushed or discarded.
  isBusy: boolean;
}>();
// loseFocus tells that the page goes with the focus, such as once the user discards the changes of one that left Confluence.
const emit = defineEmits<{ push: [pageId: string]; discard: [pageId: string]; loseFocus: [] }>();

const fileName = buildPageFileName(page.id);
const { markdown, error, failures, readAt, openLink } = useDocument(projectId, fileName, () => isShown);
const findImageUrl = useDocumentImages(projectId, PAGES_FOLDER);
const storeImage = usePageImageStore(projectId, page.id);
const pageToRead = useTemplateRef<MarkdownPlaceHandle>('pageToRead');
const editor = useTemplateRef<DocumentEditorHandle>('editor');
const { isEditing, edit, showPlaceInEditor, showPage } = useDocumentMode(projectId, fileName, {
  page: () => pageToRead.value,
  editor: () => editor.value,
});

// Null while the page is in the list. The banner is there before its message, so a screen reader says it.
const goneWarning = computed(() => (isGone ? text('dri.confluencePages.pageGoneWhileEdited') : null));
const pane = useTemplateRef<HTMLElement>('pane');
let hadFocus = false;

onBeforeUpdate(() => {
  hadFocus = pane.value?.contains(document.activeElement) ?? false;
});
onUpdated(() => {
  if (isGone && hadFocus && document.activeElement === document.body) emit('loseFocus');
});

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
  <div v-else ref="pane" class="page-pane">
    <BaseBanner v-if="isEditing" :message="goneWarning" tone="warning" />
    <PageActions
      v-if="!isGone"
      :local-state="page.localState ?? 'synced'"
      :is-editing="isEditing"
      :is-busy="isBusy"
      :has-address="page.url !== ''"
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
      :store-image="storeImage"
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
