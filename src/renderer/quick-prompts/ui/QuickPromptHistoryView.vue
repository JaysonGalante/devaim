<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue';
import { AppText, formatRelativeTime, useClock, useLanguage, useText } from '#renderer/shared/i18n/index.ts';
import { BaseErrorMessage, BaseLinkButton, BaseSectionHeader, BaseTextInput } from '#renderer/shared/ui/index.ts';
import { filterByQuery } from '#shared/filter-by-query.ts';
import { joinTexts, text } from '#shared/i18n/text.ts';
import { useQuickPrompts } from '../application/use-quick-prompts.ts';
import { promptContextLabel, promptTitle } from '../domain/prompt-labels.ts';

const emit = defineEmits<{ open: [id: string] }>();
const { prompts, isPending, error } = useQuickPrompts();
const search = shallowRef('');
const render = useText();
const { now: clock, tick } = useClock();
watch(prompts, tick);
const language = useLanguage();
const shown = computed(() =>
  filterByQuery(prompts.value, search.value, (prompt) => render(joinTexts([promptTitle(prompt), promptContextLabel(prompt)], ' '))),
);
</script>

<template>
  <div class="settings-section">
    <BaseSectionHeader :title="text('quickPrompts.section')" />
    <BaseTextInput
      v-model="search"
      type="search"
      :label="text('quickPrompts.historySearch')"
      :placeholder="text('quickPrompts.historySearch')"
    />
    <BaseErrorMessage :error="error" />
    <p v-if="!isPending && !error && shown.length === 0" class="muted"><AppText :text="text('quickPrompts.historyEmpty')" /></p>
    <ul class="quick-history history-list">
      <li v-for="prompt in shown" :key="prompt.id" class="history-row">
        <div class="history-text">
          <BaseLinkButton :label="promptTitle(prompt)" @click="emit('open', prompt.id)" />
          <span class="muted"><AppText :text="promptContextLabel(prompt)" /></span>
        </div>
        <span class="muted"><AppText :text="formatRelativeTime(prompt.updatedAt, language, clock)" /></span>
      </li>
    </ul>
  </div>
</template>

<style scoped lang="scss">
.quick-history {
  padding: 0;
  margin: 0;
  list-style: none;
}
</style>
