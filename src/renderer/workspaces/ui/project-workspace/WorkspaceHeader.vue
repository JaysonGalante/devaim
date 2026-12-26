<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseInlineField, BaseLinkButton, BaseSwitch, BaseViewHeader, type TitleHandle } from '#renderer/shared/ui/index.ts';
import type { Project } from '#shared/contract';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';

// What a project is about, where it lives, and what its agent runs with. The modelPicker slot holds the model and the
// effort. focusTitle() of its template ref gives the focus to the title.
defineProps<{
  project: Project;
  titleId: string;
  typeLabel: Text;
  // What tells the issue from another, such as its number.
  issueReference: Text;
  isDeleting: boolean;
}>();
const emit = defineEmits<{ openIssue: []; openFolder: []; move: []; delete: [] }>();
defineSlots<{ modelPicker(): unknown }>();
const isAutoMode = defineModel<boolean>('isAutoMode', { required: true });

const render = useText();
const header = useTemplateRef<TitleHandle>('header');

defineExpose({ focusTitle: () => header.value?.focusTitle() } satisfies TitleHandle);
</script>

<template>
  <BaseViewHeader ref="header" :title="project.issue.title" :title-id="titleId" is-title-focusable>
    <template #before>
      <span :class="['type-chip', `type-${project.type}`]"><AppText :text="typeLabel" /></span>
    </template>
    <template #details>
      <span v-if="project.issue.source === 'none'"><AppText :text="issueReference" /></span>
      <BaseLinkButton v-else :label="joinTexts([issueReference, '↗'], ' ')" @click="emit('openIssue')" />
      <span class="mono">{{ project.branch }}</span>
      <BaseLinkButton :label="text('projects.workspace.openFolder')" @click="emit('openFolder')" />
    </template>
    <template #actions>
      <slot name="modelPicker" />
      <BaseInlineField :label="text('projects.workspace.autoMode')" :title="render(text('projects.workspace.autoModeHint'))">
        <BaseSwitch v-model="isAutoMode" :label="text('projects.workspace.autoMode')" is-alone />
      </BaseInlineField>
      <BaseButton :label="text('projects.moveProject.action')" variant="quiet" size="regular" @click="emit('move')" />
      <BaseButton :label="text('common.delete')" variant="danger-quiet" size="regular" :is-busy="isDeleting" @click="emit('delete')" />
    </template>
  </BaseViewHeader>
</template>
