<script setup lang="ts">
import { computed, useId, useTemplateRef } from 'vue';
import { AppText, formatDateTime, formatRelativeTime, useLanguage } from '#renderer/shared/i18n/index.ts';
import { BaseArticleCard, BaseButton, BasePill, BaseSubsectionHeader, type ButtonHandle } from '#renderer/shared/ui/index.ts';
import type { Project, TaskView } from '#shared/contract';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import { describeSchedule } from '../domain/schedule.ts';
import { RUN_STATUS_TONES, describeRunStatus, describeSetup } from '../domain/task-list.ts';
import type { TaskCardHandle } from './handles.ts';

// A scheduled task: when it runs, where and with what, the warning about its model, its next and last runs, and its
// buttons. Run now waits while the task starts or runs, and keeps the focus. Log waits for a run that wrote one.
const { task, projects, warning, now, isStarting } = defineProps<{
  task: TaskView;
  projects: readonly Project[];
  warning: Text | null;
  now: number;
  isStarting: boolean;
}>();
const emit = defineEmits<{ run: []; setEnabled: [isEnabled: boolean]; edit: []; showLog: []; remove: [] }>();

const titleId = useId();
const language = useLanguage();
const logButton = useTemplateRef<ButtonHandle>('log');
const deleteButton = useTemplateRef<ButtonHandle>('delete');
const schedule = computed(() => describeSchedule(task.schedule, (date) => formatDateTime(date, language)));
const nextRun = computed(() =>
  task.nextRunAt
    ? joinTexts([formatDateTime(task.nextRunAt, language), ' (', formatRelativeTime(task.nextRunAt, language, now), ')'], '')
    : text('scheduling.tasks.none'),
);
// After the space that parts it from the pill of the run.
const lastRunTime = computed(() =>
  joinTexts([' ', formatRelativeTime(task.lastRun?.startedAt ?? task.lastRun?.scheduledFor ?? '', language, now)], ''),
);

defineExpose({
  // The card may be out of view, above the log that closes: the page stays where it is.
  focusLogButton: () => {
    logButton.value?.focus({ preventScroll: true });
  },
  focusDeleteButton: () => {
    deleteButton.value?.focus();
  },
} satisfies TaskCardHandle);
</script>

<template>
  <BaseArticleCard :class="['task-card', { 'is-paused': !task.isEnabled }]" :aria-labelledby="titleId">
    <div class="task-main">
      <BaseSubsectionHeader :title-id="titleId">
        <template #title>{{ task.name }}<BasePill v-if="!task.isEnabled" :label="text('scheduling.tasks.paused')" /></template>
      </BaseSubsectionHeader>
      <p><AppText :text="schedule" /></p>
      <p class="muted"><AppText :text="describeSetup(task, projects)" /></p>
      <p v-if="warning" class="model-warning"><AppText :text="warning" /></p>
    </div>
    <dl class="task-facts">
      <dt><AppText :text="text('scheduling.tasks.nextRun')" /></dt>
      <dd><AppText :text="nextRun" /></dd>
      <dt><AppText :text="text('scheduling.tasks.lastRun')" /></dt>
      <dd>
        <template v-if="task.lastRun">
          <BasePill :label="describeRunStatus(task.lastRun.status)" :tone="RUN_STATUS_TONES[task.lastRun.status]" />
          <AppText :text="lastRunTime" />
        </template>
        <AppText v-else :text="text('scheduling.tasks.never')" />
      </dd>
    </dl>
    <div class="task-actions">
      <BaseButton
        :label="text('scheduling.tasks.runNow')"
        :is-busy="isStarting || task.lastRun?.status === 'running'"
        @click="emit('run')"
      />
      <BaseButton
        :label="text(task.isEnabled ? 'scheduling.tasks.pause' : 'scheduling.tasks.resume')"
        variant="quiet"
        @click="emit('setEnabled', !task.isEnabled)"
      />
      <BaseButton :label="text('common.edit')" variant="quiet" @click="emit('edit')" />
      <BaseButton
        ref="log"
        :label="text('scheduling.tasks.log')"
        variant="quiet"
        :disabled="!task.lastRun?.logPath"
        @click="emit('showLog')"
      />
      <BaseButton ref="delete" :label="text('common.delete')" variant="danger-quiet" @click="emit('remove')" />
    </div>
  </BaseArticleCard>
</template>
