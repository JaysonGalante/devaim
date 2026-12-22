<script setup lang="ts">
import { ModelPicker } from '#renderer/agents/index.ts';
import type { ScheduledTask } from '#shared/contract';
import { useTaskDialog } from '../application/use-task-dialog.ts';
import TaskDialog from './TaskDialog.vue';

// The dialog of a task, a new one when task is null, while the screen draws it. saved reports the task saved; close
// reports Cancel or Escape.
const { task } = defineProps<{ task: ScheduledTask | null }>();
const emit = defineEmits<{ saved: []; close: [] }>();

const { projects, modelList, error, failures, isSaving, save } = useTaskDialog(() => task, {
  onSaved: () => {
    emit('saved');
  },
});
</script>

<template>
  <TaskDialog
    :task="task"
    :projects="projects"
    :error="error"
    :failures="failures"
    :is-saving="isSaving"
    @save="save"
    @close="emit('close')"
  >
    <template #modelPicker="{ agent, choose }">
      <ModelPicker :model-value="agent" :model-list="modelList" @update:model-value="choose" />
    </template>
  </TaskDialog>
</template>
