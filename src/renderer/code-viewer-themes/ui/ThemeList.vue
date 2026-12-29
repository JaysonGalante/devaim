<script setup lang="ts">
import { computed, ref } from 'vue';
import { BaseRadioList, BaseStatusMessage, BaseTextInput, type RadioListGroup } from '#renderer/shared/ui/index.ts';
import { AUTO_CODE_VIEWER_THEME_ID } from '#shared/contract';
import { type MessageKey, rawText, text } from '#shared/i18n/text.ts';
import { type ListedTheme, searchThemes } from '../domain/themes.ts';
import ThemeMarks from './ThemeMarks.vue';

// The themes to choose from, with a search. A choice applies at once. Auto stays whatever the search.
const { themes, unsavedIds } = defineProps<{ themes: readonly ListedTheme[]; unsavedIds: ReadonlySet<string> }>();
const chosen = defineModel<string>({ required: true });

const query = ref('');
const found = computed(() => searchThemes(themes, query.value));
const listedById = computed(() => new Map(themes.map((listed) => [listed.theme.id, listed])));
const groups = computed(() => [
  { id: 'auto', options: [{ value: AUTO_CODE_VIEWER_THEME_ID, label: text('settings.codeThemes.auto') }] },
  ...buildGroup(
    'custom',
    'settings.codeThemes.custom',
    found.value.filter(({ isBuiltIn }) => !isBuiltIn),
  ),
  ...buildGroup(
    'built-in',
    'settings.codeThemes.builtIn',
    found.value.filter(({ isBuiltIn }) => isBuiltIn),
  ),
]);

function buildGroup(id: string, title: MessageKey, listed: readonly ListedTheme[]): Array<RadioListGroup<string>> {
  if (listed.length === 0) return [];
  const options = listed.map(({ theme }) => ({ value: theme.id, label: rawText(theme.name) }));
  return [{ id, label: text(title, { count: listed.length }), options }];
}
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
      <template #after="{ value }">
        <ThemeMarks :listed="listedById.get(value)" :is-unsaved="unsavedIds.has(value)" />
      </template>
    </BaseRadioList>
    <BaseStatusMessage class="nothing-found" :message="found.length === 0 ? text('common.nothingFound') : null" />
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
