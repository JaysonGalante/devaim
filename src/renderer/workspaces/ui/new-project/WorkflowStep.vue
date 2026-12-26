<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from 'vue';
import {
  BaseErrorMessage,
  BaseField,
  BaseRadioCards,
  BaseTextInput,
  type RadioCard,
  type RadioCardsHandle,
} from '#renderer/shared/ui/index.ts';
import type { ProjectType, ProjectTypeLabels } from '#shared/contract';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import type { TypeSuggestion } from '../../domain/suggested-type.ts';

// The second step of a new project: its type, on four cards, then where and how it runs, which the defaults slot draws, and
// why the last creation failed. The address of the Confluence page shows once the user picks the type that reads it.
const { projectTypes, isTitleOnly, suggestion } = defineProps<{
  projectTypes: ProjectTypeLabels;
  // A title alone starts a free project only.
  isTitleOnly: boolean;
  suggestion: TypeSuggestion | null;
  error: unknown;
  failures: number;
}>();
defineSlots<{ defaults(): unknown }>();
const type = defineModel<ProjectType | null>('type', { required: true });
const confluencePageUrl = defineModel<string>('confluencePageUrl', { required: true });

const PAGE_EXAMPLE = rawText('https://….atlassian.net/wiki/spaces/KEY/pages/123456/Title');

const cards = useTemplateRef<RadioCardsHandle>('cards');

const options = computed(
  (): ReadonlyArray<RadioCard<ProjectType>> =>
    (Object.keys(projectTypes) as ProjectType[]).map((value) => ({
      value,
      label: text(projectTypes[value].label),
      description: text(projectTypes[value].description),
      disabled: isTitleOnly && value !== 'free',
      ...(!isTitleOnly && value === suggestion?.type && { badge: text('projects.newProject.suggested') }),
    })),
);
const hint = computed((): Text | undefined => {
  if (isTitleOnly) return text('projects.newProject.otherTypesNeedIssue');
  if (suggestion?.reason) return suggestion.reason;
  return type.value === null ? text('projects.newProject.pickType') : undefined;
});

onMounted(() => {
  cards.value?.focus();
});
</script>

<template>
  <BaseRadioCards ref="cards" v-model="type" :legend="text('projects.newProject.typeLegend')" :hint="hint" :options="options">
    <template #marker="{ value }"><span :class="['type-marker', `type-${value}`]"></span></template>
  </BaseRadioCards>
  <BaseField v-if="type === 'dri'" :label="text('projects.newProject.confluencePage')">
    <BaseTextInput v-model="confluencePageUrl" type="url" :placeholder="PAGE_EXAMPLE" />
  </BaseField>
  <slot name="defaults" />
  <BaseErrorMessage :error="error" :announcement="failures" is-scrolled-to />
</template>
