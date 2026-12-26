<script setup lang="ts">
import { onMounted, useTemplateRef, watch } from 'vue';
import { useMockups } from '../application/use-mockups.ts';
import MockupsPanel from './MockupsPanel.vue';
import type { MockupsPanelHandle } from './handles.ts';

// The Mockups tab of a DRI project. The workspace mounts it the first time the tab shows, and keeps it until it closes.
const { projectId, isShown, lastShow } = defineProps<{
  projectId: string;
  isShown: boolean;
  // The last time that the tab was shown, a new object each time. isFocusKept leaves the focus where it is.
  lastShow: { readonly isFocusKept?: boolean } | null;
}>();

const { links, link, chooseLink, mockups, frame, showFrame, isLoading, error, failures, readAt, isReading, refresh, openInFigma } =
  useMockups(projectId, () => isShown);
const panel = useTemplateRef<MockupsPanelHandle>('panel');

function takeFocus(): void {
  if (lastShow && !lastShow.isFocusKept) panel.value?.focus();
}

onMounted(takeFocus);
watch(() => lastShow, takeFocus, { flush: 'post' });
</script>

<template>
  <MockupsPanel
    ref="panel"
    :links="links"
    :link="link"
    :mockups="mockups"
    :frame="frame"
    :is-loading="isLoading"
    :error="error"
    :failures="failures"
    :read-at="readAt"
    :is-reading="isReading"
    @choose-link="chooseLink"
    @show-frame="showFrame"
    @refresh="refresh"
    @open-in-figma="openInFigma"
  />
</template>
