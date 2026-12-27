<script setup lang="ts">
import { computed, reactive } from 'vue';
import { BaseButton, BaseCard } from '#renderer/shared/ui/index.ts';
import type { QuestionAnswers, QuestionRequest } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { type AnswerDraft, buildAnswers, buildEmptyDraft } from '../domain/requests.ts';
import QuestionFields from './QuestionFields.vue';

// What the agent asks the user, one question or several in one form. Null dismisses them all, which stops the agent.
const { request, isBusy } = defineProps<{ request: QuestionRequest; isBusy: boolean }>();
const emit = defineEmits<{ answer: [answers: QuestionAnswers | null] }>();

const drafts = reactive<Record<string, AnswerDraft>>(
  Object.fromEntries(request.questions.map((question) => [question.id, buildEmptyDraft(question)])),
);
const answers = computed(() => buildAnswers(request.questions, drafts));

function send(): void {
  if (answers.value && !isBusy) emit('answer', answers.value);
}
</script>

<template>
  <BaseCard class="question-card" :title="text('conversations.answer.title')" :title-level="3">
    <form class="question-form" @submit.prevent="send">
      <template v-for="question in request.questions" :key="question.id">
        <QuestionFields
          :model-value="drafts[question.id] ?? buildEmptyDraft(question)"
          :question="question"
          @update:model-value="drafts[question.id] = $event"
        />
      </template>
      <div class="question-actions">
        <BaseButton :label="text('conversations.answer.send')" variant="primary" type="submit" :is-busy="isBusy || answers === null" />
        <BaseButton :label="text('conversations.answer.dismiss')" variant="quiet" :is-busy="isBusy" @click="emit('answer', null)" />
      </div>
    </form>
  </BaseCard>
</template>

<style scoped lang="scss">
.question-card {
  border-color: var(--accent);
}

.question-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.question-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
