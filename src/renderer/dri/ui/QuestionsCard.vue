<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { text } from '#shared/i18n/text.ts';
import { describeQuestion } from '../domain/check-items.ts';
import type { Question } from '../domain/dri-status.ts';
import CheckList from './CheckList.vue';
import ScrollingCard from './ScrollingCard.vue';

// The questions left to answer, over the answered ones, which are folded until the user opens them.
const { questions } = defineProps<{ questions: readonly Question[] }>();

const open = computed(() => questions.filter(({ isAnswered }) => !isAnswered).map(describeQuestion));
const answered = computed(() => questions.filter(({ isAnswered }) => isAnswered).map(describeQuestion));
</script>

<template>
  <ScrollingCard :title="text('dri.dashboard.openQuestions')" :count="open.length">
    <p v-if="open.length === 0" class="muted">
      <AppText :text="questions.length === 0 ? text('dri.dashboard.noQuestionYet') : text('dri.dashboard.allAnswered')" />
    </p>
    <CheckList v-else :items="open" />
    <details v-if="answered.length > 0" class="answered-questions">
      <summary><AppText :text="text('dri.dashboard.answered', { count: answered.length })" /></summary>
      <CheckList :items="answered" />
    </details>
  </ScrollingCard>
</template>
