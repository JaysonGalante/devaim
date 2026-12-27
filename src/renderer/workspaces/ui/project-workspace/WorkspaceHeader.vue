<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import {
  BaseIconButton,
  BaseInlineField,
  BaseLinkButton,
  BasePillPopover,
  BaseSwitch,
  BaseViewHeader,
  type TitleHandle,
} from '#renderer/shared/ui/index.ts';
import type { Project } from '#shared/contract';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';

// What a project is about, where it lives, and what its agent runs with. A pill shows the model and the effort, and opens the
// panel that changes them, which the modelPicker slot draws. focusTitle() of its template ref gives the focus to the title.
defineProps<{
  project: Project;
  titleId: string;
  typeLabel: Text;
  // What tells the issue from another, such as its number.
  issueReference: Text;
  agentLabel: Text;
  // Why the model cannot run.
  agentWarning: Text | null;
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
      <BasePillPopover
        icon="sparkle"
        :label="agentLabel"
        :aria-label="text('projects.newProject.agentPill', { agent: agentLabel })"
        :panel-label="text('projects.workspace.agentPanelLabel')"
        :problem="agentWarning"
      >
        <slot name="modelPicker" />
      </BasePillPopover>
      <BaseInlineField :label="text('projects.workspace.autoMode')" :title="render(text('projects.workspace.autoModeHint'))">
        <BaseSwitch v-model="isAutoMode" :label="text('projects.workspace.autoMode')" is-alone />
      </BaseInlineField>
      <div class="project-actions">
        <BaseIconButton icon="folder-move" :label="text('projects.moveProject.action')" @click="emit('move')" />
        <BaseIconButton icon="trash" variant="danger" :label="text('common.delete')" :is-busy="isDeleting" @click="emit('delete')" />
      </div>
    </template>
  </BaseViewHeader>
</template>

<style scoped lang="scss">
// What acts on the project itself, apart from what its agent runs with: twice the gap of the controls before it.
.project-actions {
  display: flex;
  gap: var(--space-2-5);
  margin-left: var(--space-2-5);
}
</style>
