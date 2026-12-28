<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from 'vue';
import { BaseCheckbox, BaseCheckboxList, BaseField, BaseFieldset, BaseRadioCards, BaseTextarea } from '#renderer/shared/ui/index.ts';
import type { AgentQuestion } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import type { AnswerDraft } from '../domain/requests.ts';

// One question of the agent: its options, and the words of the user when it takes them.
const { question } = defineProps<{ question: AgentQuestion }>();
const draft = defineModel<AnswerDraft>({ required: true });

// The value of the card for the words of the user. No option of the agent has it.
const OWN = '\u0000own';

const cards = computed(() => [
  ...question.options,
  ...(question.takesOwnWords
    ? [{ value: OWN, label: text('conversations.answer.ownWords'), description: text('conversations.answer.ownWordsHint') }]
    : []),
]);
const choice = computed({
  get: () => (draft.value.isOwn ? OWN : (draft.value.chosen[0] ?? null)),
  set: (value) => {
    draft.value = { ...draft.value, isOwn: value === OWN, chosen: value === null || value === OWN ? [] : [value] };
  },
});
const chosen = computed({
  get: () => draft.value.chosen,
  set: (values) => {
    draft.value = { ...draft.value, chosen: values };
  },
});
const isOwn = computed({
  get: () => draft.value.isOwn,
  set: (value) => {
    draft.value = { ...draft.value, isOwn: value };
  },
});
const words = computed({
  get: () => draft.value.words,
  set: (value) => {
    draft.value = { ...draft.value, words: value };
  },
});
const ownWords = useTemplateRef<HTMLElement>('ownWords');

// The field opens under the options, which can fill the view.
async function showOwnWords(): Promise<void> {
  await nextTick();
  ownWords.value?.scrollIntoView({ block: 'nearest' });
}
watch(() => draft.value.isOwn && question.options.length > 0, showOwnWords);
const legend = computed(() => question.text || question.title);
</script>

<template>
  <div class="question">
    <BaseField v-if="question.options.length === 0" :label="legend">
      <BaseTextarea v-model="words" rows="2" is-growing />
    </BaseField>
    <template v-else>
      <BaseFieldset v-if="question.canChooseSeveral" :legend="legend" :hint="text('conversations.answer.multipleHint')" is-spaced>
        <BaseCheckboxList v-model="chosen" :options="question.options.map((option) => ({ ...option, hint: option.description }))" />
        <BaseCheckbox v-if="question.takesOwnWords" v-model="isOwn" :label="text('conversations.answer.ownWords')" />
      </BaseFieldset>
      <BaseRadioCards v-else v-model="choice" :legend="legend" :options="cards" is-stacked />
      <div v-if="draft.isOwn" ref="ownWords" class="own-words">
        <BaseField :label="text('conversations.answer.ownWordsLabel')" is-label-muted>
          <BaseTextarea v-model="words" rows="2" is-growing />
        </BaseField>
      </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
.question {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

// It comes in view with the button under it.
.own-words {
  scroll-margin-bottom: 5rem;
}
</style>
