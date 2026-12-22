<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseButton, BaseCard, BaseEmptyState, BaseErrorMessage, BaseViewHeader, type ButtonHandle } from '#renderer/shared/ui/index.ts';
import type { Project, TaskView } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { chooseTaskAfterDeletion } from '../domain/task-list.ts';
import type { ShownLog } from '../domain/task-log.ts';
import type { ScheduledTasksHandle, TaskCardHandle } from './handles.ts';
import TaskCard from './TaskCard.vue';

// The scheduled tasks, each in its card, why the last change or read failed above them, and the log of the last run of
// one under them. An error scrolls into view as it shows, and so does a log that the user opens: the list can be longer
// than the window. A log that opens as a run ends leaves the page where it is. Closing the log gives the focus back to
// the Log of its task.
const { tasks, error, failures, log } = defineProps<{
  tasks: readonly TaskView[] | undefined;
  projects: readonly Project[];
  modelWarnings: ReadonlyMap<string, Text>;
  now: number;
  error: unknown;
  failures: number;
  startingTaskIds: ReadonlySet<string>;
  log: ShownLog | null;
}>();
const emit = defineEmits<{
  create: [];
  edit: [task: TaskView];
  run: [task: TaskView];
  setEnabled: [taskId: string, isEnabled: boolean];
  remove: [taskId: string];
  showLog: [taskId: string];
  closeLog: [];
}>();

const render = useText();
const newTaskButton = useTemplateRef<ButtonHandle>('newTask');
const body = useTemplateRef<HTMLElement>('body');
const cards = new Map<string, TaskCardHandle>();
// A log is that of a task of the list: it goes with it.
const loggedTask = computed(() => tasks?.find(({ id }) => id === log?.taskId));
let isLogAsked = false;

function keepCard(taskId: string, handle: unknown): void {
  if (handle === null) cards.delete(taskId);
  else cards.set(taskId, handle as TaskCardHandle);
}

function askForLog(taskId: string): void {
  isLogAsked = true;
  emit('showLog', taskId);
}

function closeLog(taskId: string): void {
  isLogAsked = false;
  emit('closeLog');
  cards.get(taskId)?.focusLogButton();
}

// The styles of the window lay out the error and the card of the log as direct children of the body.
async function scrollToChild(selector: '[role="alert"]' | 'section'): Promise<void> {
  await nextTick();
  const child = [...(body.value?.children ?? [])].find((candidate) => candidate.matches(selector));
  child?.scrollIntoView({ block: 'nearest' });
}

watch(
  () => failures,
  () => scrollToChild('[role="alert"]'),
);
watch(
  () => log,
  async () => {
    if (!log || !isLogAsked) return;
    isLogAsked = false;
    await scrollToChild('section');
  },
);

defineExpose({
  focusAfterDeletion: (index) => {
    if (document.activeElement !== document.body) return;
    const next = chooseTaskAfterDeletion(index, tasks ?? []);
    const card = next && cards.get(next.id);
    if (card) card.focusDeleteButton();
    else newTaskButton.value?.focus();
  },
} satisfies ScheduledTasksHandle);
</script>

<template>
  <section class="tasks-view">
    <BaseViewHeader :title="text('common.scheduledTasks')" :description="text('scheduling.tasks.description')">
      <template #actions>
        <BaseButton ref="newTask" :label="text('scheduling.tasks.newTask')" variant="primary" size="regular" @click="emit('create')" />
      </template>
    </BaseViewHeader>
    <div ref="body" class="panel-scroll tasks-body">
      <BaseErrorMessage :key="failures" :error="error" />
      <div v-if="tasks" class="task-list">
        <BaseEmptyState v-if="tasks.length === 0" :message="text('scheduling.tasks.empty')" />
        <TaskCard
          v-for="task in tasks"
          :key="task.id"
          :ref="(handle) => keepCard(task.id, handle)"
          :task="task"
          :projects="projects"
          :warning="modelWarnings.get(task.id) ?? null"
          :now="now"
          :is-starting="startingTaskIds.has(task.id)"
          @run="emit('run', task)"
          @set-enabled="emit('setEnabled', task.id, $event)"
          @edit="emit('edit', task)"
          @show-log="askForLog(task.id)"
          @remove="emit('remove', task.id)"
        />
      </div>
      <BaseCard v-if="log && loggedTask" :title="text('scheduling.tasks.lastRunTitle', { name: loggedTask.name })">
        <template #actions><BaseButton :label="text('common.close')" variant="quiet" @click="closeLog(log.taskId)" /></template>
        <BaseErrorMessage v-if="log.error" :error="log.error" />
        <pre
          v-else
          class="log-view"
          tabindex="0"
          :aria-label="render(text('scheduling.tasks.logLabel'))"
        ><AppText v-for="(part, index) in log.parts ?? [text('scheduling.tasks.noLog')]" :key="index" :text="part" /></pre>
      </BaseCard>
    </div>
  </section>
</template>
