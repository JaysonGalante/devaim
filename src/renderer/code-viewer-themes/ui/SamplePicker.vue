<script setup lang="ts">
import { computed, ref } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import { BaseSearchPicker } from '#renderer/shared/ui/index.ts';
import { joinTexts, rawText, text } from '#shared/i18n/text.ts';
import { type CodeSample, searchSamples } from '../domain/samples.ts';
import SampleName from './SampleName.vue';

// The language, or the framework, of the preview, and the dropdown that chooses another one.
const { chosen } = defineProps<{ chosen: CodeSample }>();
const emit = defineEmits<{ choose: [id: string] }>();

const render = useText();
const typed = ref('');
// The dropdown asks for a tab, and shows none when there is only one.
const tab = ref<'all'>('all');
const groups = computed(() => searchSamples(typed.value, render).map(({ id, label, samples }) => ({ id, label, options: samples })));
</script>

<template>
  <div class="sample-picker">
    <BaseSearchPicker
      v-model="typed"
      v-model:tab="tab"
      :label="text('settings.codeThemes.sample')"
      :button-label="joinTexts([text('settings.codeThemes.sample'), rawText(chosen.name)], ', ')"
      :placeholder="text('settings.codeThemes.searchSample')"
      :tabs="[]"
      :tabs-label="text('settings.codeThemes.sample')"
      :groups="groups"
      :chosen-id="chosen.id"
      :empty-message="text('common.nothingFound')"
      @choose="emit('choose', $event)"
      @closed="typed = ''"
    >
      <template #value><SampleName :sample="chosen" /></template>
      <template #option="{ option }"><SampleName class="sample-option" :sample="option" :is-chosen="option.id === chosen.id" /></template>
    </BaseSearchPicker>
  </div>
</template>

<style scoped lang="scss">
.sample-picker {
  display: flex;
  flex: 0 1 190px;
  min-width: 0;
}

.sample-option {
  padding: var(--space-1) var(--space-3);
}
</style>
