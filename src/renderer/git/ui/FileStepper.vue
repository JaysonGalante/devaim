<script setup lang="ts">
import { computed } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseIconButton, BaseStatusMessage } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { FileChoice } from '../domain/changes-views.ts';
import type { FileStep } from '../domain/file-stepper.ts';

const { step } = defineProps<{ step: FileStep }>();
const emit = defineEmits<{ choose: [file: FileChoice] }>();
const render = useText();

const label = computed(() =>
  step.position === null
    ? text('projects.changes.fileHiddenByList')
    : text('projects.changes.filePositionLabel', { position: step.position, total: step.total }),
);
const position = computed(() =>
  step.position === null
    ? text('projects.changes.fileHidden')
    : text('projects.changes.filePosition', { position: step.position, total: step.total }),
);

function choose(file: FileChoice | undefined): void {
  if (file) emit('choose', file);
}
</script>

<template>
  <div class="file-stepper" role="group" :aria-label="render(text('projects.changes.fileStepper'))">
    <BaseIconButton
      class="previous"
      size="small"
      icon="chevron"
      :label="text('projects.changes.previousFile')"
      :aria-disabled="step.previous === undefined || undefined"
      @click="choose(step.previous)"
    />
    <span class="file-position" aria-hidden="true" :title="render(label)"><AppText :text="position" /></span>
    <BaseStatusMessage :message="label" is-visually-hidden />
    <BaseIconButton
      size="small"
      icon="chevron"
      :label="text('projects.changes.nextFile')"
      :aria-disabled="step.next === undefined || undefined"
      @click="choose(step.next)"
    />
  </div>
</template>

<style scoped lang="scss">
.file-stepper {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1);
  max-width: 100%;
}

.file-position {
  min-width: 7ch;
  color: var(--text-muted);
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.previous :deep(svg) {
  transform: rotate(180deg);
}
</style>
