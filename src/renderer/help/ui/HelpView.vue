<script setup lang="ts">
import { computed } from 'vue';
import { BaseButton, BaseSectionedLayout, BaseViewHeader } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import { useHelp } from '../application/use-help.ts';
import { HELP_PAGES, type HelpPageId } from '../domain/help-pages.ts';
import HelpArticle from './HelpArticle.vue';

// Help: the folder of the log, its navigation, and its pages. The shell holds the page shown, null or unknown for the first one. A page has
// no control but its links, so its content is a stop of its own, for the keyboard to scroll it.
const { section } = defineProps<{ section: string | null }>();
const emit = defineEmits<{ 'update:section': [pageId: HelpPageId] }>();

const { language, resolveImageUrl, openLink, openLogFolder } = useHelp();
const selected = computed<HelpPageId>({
  get: () => HELP_PAGES.find(({ id }) => id === section)?.id ?? HELP_PAGES[0].id,
  set: (pageId) => {
    emit('update:section', pageId);
  },
});
</script>

<template>
  <BaseSectionedLayout v-model="selected" :sections="HELP_PAGES" :nav-label="text('app.help.navLabel')" is-content-focusable>
    <template #header>
      <BaseViewHeader :title="text('app.help.title')" :description="text('app.help.description')">
        <template #actions><BaseButton :label="text('app.help.openLogFolder')" @click="openLogFolder" /></template>
      </BaseViewHeader>
    </template>
    <template v-for="page in HELP_PAGES" :key="page.id" #[page.id]>
      <HelpArticle :markdown="page.markdown[language]" :resolve-image-url="resolveImageUrl" @open-link="openLink" />
    </template>
  </BaseSectionedLayout>
</template>
