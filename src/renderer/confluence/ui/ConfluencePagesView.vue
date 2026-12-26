<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import { useHasUnsavedText } from '#renderer/projects/index.ts';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseCard, BaseErrorMessage, BaseHint, BaseRefreshButton, BaseStatusMessage, type TitleHandle } from '#renderer/shared/ui/index.ts';
import type { PageNode } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { findFirstPage, findPageNode } from '#shared/page-tree.ts';
import { useConfluencePages } from '../application/use-confluence-pages.ts';
import { buildPageFileName } from '../domain/page-copies.ts';
import LinkPageForm from './LinkPageForm.vue';
import OpenPageView from './OpenPageView.vue';
import PageTree from './PageTree.vue';
import type { OpenPageHandle } from './handles.ts';

// The card of the Confluence pages of a project: their list, and the page that the user opened. It asks for the root page
// while the project has none, and while the one it has could not be copied.
const { projectId, isShown } = defineProps<{ projectId: string; isShown: boolean }>();

const {
  isLinked,
  tree,
  readError,
  readFailures,
  copyState,
  hasSyncFailed,
  isSyncing,
  isBusy,
  link,
  linkError,
  linkFailures,
  sync,
  push,
  discard,
  changeFailure,
} = useConfluencePages(projectId, () => isShown);
const hasUnsavedText = useHasUnsavedText(projectId);
const card = useTemplateRef<TitleHandle>('card');
const openPage = useTemplateRef<OpenPageHandle>('openPage');
// The page on screen, as the list last had it: it can leave Confluence while the user edits it.
const page = shallowRef<PageNode | null>(null);
const findInList = (id: string) => (tree.value ? findPageNode(tree.value.root, id) : null);
const isPageGone = computed(() => page.value !== null && findInList(page.value.id) === null);
let lastChoice: string | null = null;
const isLinkAsked = computed(() => !isLinked.value || (tree.value === null && hasSyncFailed.value));
const error = computed(() => {
  const failure = changeFailure.value;
  return failure !== null && failure.pageId === page.value?.id ? failure.error : readError.value;
});

// Opens the page whose text could not be saved before devaim quit, for example, or else the root.
const findPageToOpen = (root: PageNode) => findFirstPage(root, ({ id }) => hasUnsavedText(buildPageFileName(id))) ?? root;

watch(
  tree,
  (next) => {
    if (next) page.value = page.value ? (findInList(page.value.id) ?? page.value) : findPageToOpen(next.root);
  },
  { immediate: true },
);

// The page on screen stays while its text cannot be saved. The user can choose another one during the save.
async function choosePage(chosen: PageNode): Promise<void> {
  lastChoice = chosen.id;
  if (openPage.value && !(await openPage.value.showPage())) return;
  if (lastChoice === chosen.id) page.value = findInList(chosen.id) ?? chosen;
}

// Another page can have opened during the save that comes before the question.
async function changeOpenPage(pageId: string, change: (pageId: string) => Promise<void>): Promise<void> {
  if (pageId === page.value?.id) await change(pageId);
}
</script>

<template>
  <BaseCard ref="card" :title="text('dri.confluencePages.title')" :title-level="2" is-title-focusable>
    <template v-if="isLinked" #actions>
      <BaseStatusMessage :message="copyState?.isNews ? copyState.text : null" />
      <p v-if="copyState && !copyState.isNews" class="muted"><AppText :text="copyState.text" /></p>
      <BaseRefreshButton :label="text('dri.confluencePages.syncNow')" :is-reading="isSyncing" :is-unavailable="isBusy" @click="sync" />
    </template>
    <LinkPageForm
      v-if="isLinkAsked"
      :is-busy="isBusy"
      :error="linkError"
      :failures="linkFailures"
      @link="link"
      @lose-focus="card?.focusTitle()"
    />
    <template v-else>
      <BaseHint :message="text('dri.confluencePages.editHint')" />
      <BaseErrorMessage :key="readFailures" :error="error" />
      <div class="page-browser">
        <PageTree :tree="tree" :current-page-id="page?.id ?? null" @choose="choosePage" />
        <OpenPageView
          v-if="page"
          :key="page.id"
          ref="openPage"
          :project-id="projectId"
          :page="page"
          :is-gone="isPageGone"
          :is-shown="isShown"
          :is-busy="isBusy"
          @push="changeOpenPage($event, push)"
          @discard="changeOpenPage($event, discard)"
          @lose-focus="card?.focusTitle()"
        />
      </div>
    </template>
  </BaseCard>
</template>
