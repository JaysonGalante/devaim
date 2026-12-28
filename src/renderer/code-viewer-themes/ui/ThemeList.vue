<script setup lang="ts">
import { computed, ref } from 'vue';
import { BaseRadioList, BaseStatusMessage, BaseTextInput } from '#renderer/shared/ui/index.ts';
import { AUTO_CODE_VIEWER_THEME_ID } from '#shared/contract';
import { rawText, text } from '#shared/i18n/text.ts';
import { searchThemes } from '../domain/themes.ts';
import ThemeColors from './ThemeColors.vue';

// The themes to choose from, with a search. A choice applies at once. Auto stays whatever the search.
const chosen = defineModel<string>({ required: true });

const query = ref('');
const themes = computed(() => searchThemes(query.value));
const groups = computed(() => [
  { id: 'auto', options: [{ value: AUTO_CODE_VIEWER_THEME_ID, label: text('settings.codeThemes.auto') }] },
  {
    id: 'built-in',
    label: text('settings.codeThemes.builtIn', { count: themes.value.length }),
    options: themes.value.map(({ id, name }) => ({ value: id, label: rawText(name) })),
  },
]);
</script>

<template>
  <div class="theme-list">
    <BaseTextInput
      v-model="query"
      class="theme-search"
      type="search"
      :label="text('settings.codeThemes.search')"
      :placeholder="text('settings.codeThemes.search')"
    />
    <BaseRadioList v-model="chosen" :label="text('settings.codeThemes.title')" :groups="groups" :is-filtered="query.trim() !== ''">
      <template #after="{ value }"><ThemeColors :theme-id="value" /></template>
    </BaseRadioList>
    <BaseStatusMessage class="nothing-found" :message="themes.length === 0 ? text('common.nothingFound') : null" />
  </div>
</template>

<style scoped lang="scss">
.theme-list {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: var(--space-2-5) 0;
}

.theme-search {
  flex: none;
  width: auto;
  margin: 0 var(--space-2-5) var(--space-2);
}

.nothing-found {
  margin: 0;
  padding: var(--space-2) var(--space-3);
}

.nothing-found:empty {
  padding: 0;
}
</style>
