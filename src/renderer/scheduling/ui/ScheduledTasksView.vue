<script setup lang="ts">
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import type { TaskView } from '#shared/contract';
import { useScheduledTasks } from '../application/use-scheduled-tasks.ts';
import type { ScheduledTasksHandle } from './handles.ts';
import ScheduledTasks from './ScheduledTasks.vue';
import TaskDialogView from './TaskDialogView.vue';

// The scheduled tasks, with the dialog that creates or edits one. The shell hides the view while another one shows:
// lastShow is a new object each time it shows it, and the tasks are read again then. The first time, they are read as
// the view mounts.
const { lastShow } = defineProps<{ lastShow: object }>();

const {
  tasks,
  projects,
  modelWarnings,
  now,
  error,
  failures,
  startingTaskIds,
  log,
  run,
  setEnabled,
  remove,
  showLog,
  closeLog,
  readAgain,
} = useScheduledTasks();
const screen = useTemplateRef<ScheduledTasksHandle>('screen');
// While the dialog is open, the task it edits, as it was then, or null for a new one.
const dialog = shallowRef<{ readonly task: TaskView | null } | null>(null);
const editedTask = computed(() => {
  const task = dialog.value?.task ?? null;
  return tasks.value?.find(({ id }) => id === task?.id) ?? task;
});

watch(() => lastShow, readAgain);

// A saved task joins the tasks read: when their read failed, they are read again, with this one.
function closeSavedDialog(): void {
  dialog.value = null;
  if (!tasks.value) readAgain();
}

// The focus was on the Delete of the task, and falls to the page as it leaves the list: another control takes it.
async function removeTask(taskId: string): Promise<void> {
  const index = tasks.value?.findIndex(({ id }) => id === taskId) ?? -1;
  await remove(taskId);
  await nextTick();
  screen.value?.focusAfterDeletion(index);
}
</script>

<template>
  <ScheduledTasks
    ref="screen"
    :tasks="tasks"
    :projects="projects"
    :model-warnings="modelWarnings"
    :now="now"
    :error="error"
    :failures="failures"
    :starting-task-ids="startingTaskIds"
    :log="log"
    @create="dialog = { task: null }"
    @edit="dialog = { task: $event }"
    @run="run"
    @set-enabled="setEnabled"
    @remove="removeTask"
    @show-log="showLog"
    @close-log="closeLog"
  />
  <TaskDialogView v-if="dialog" :task="editedTask" @saved="closeSavedDialog" @close="dialog = null" />
</template>
