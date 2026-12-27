<script setup lang="ts">
import { ModelPicker, type ModelSelection } from '#renderer/agents/index.ts';
import { BaseHint } from '#renderer/shared/ui/index.ts';
import type { ModelList } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

// The panel of the model and the effort of a project, new or open. While OpenCode picks the model, a note says what it may pick.
defineProps<{ modelList: ModelList }>();
const selection = defineModel<ModelSelection>({ required: true });
</script>

<template>
  <ModelPicker v-model="selection" :model-list="modelList" />
  <BaseHint v-if="!selection.model" :message="text('projects.newProject.defaultModelWarning')" />
</template>
