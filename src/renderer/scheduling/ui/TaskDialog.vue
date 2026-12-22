<script setup lang="ts">
import { computed, shallowReactive } from 'vue';
import {
  BaseButton,
  BaseCheckbox,
  BaseCheckboxGroup,
  BaseDialog,
  BaseErrorMessage,
  BaseField,
  BaseFieldset,
  BaseInlineField,
  BaseRadioGroup,
  BaseSelect,
  BaseTextarea,
  BaseTextInput,
  type SelectOption,
} from '#renderer/shared/ui/index.ts';
import type { Project, Schedule, ScheduledTask } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { WEEK_DAYS } from '../domain/schedule.ts';
import { type TaskForm, listRunPlaces, toTaskForm } from '../domain/task-form.ts';

// The dialog that creates a scheduled task, or edits one, open while the screen draws it, and why the last save failed
// under its fields. The fields are filled once, from the task: only the user changes them then. The fields of the kind
// of schedule not chosen leave the form, so that a date half typed does not hold it back. While the task is saved, the
// dialog stays open, so that the user sees the answer. The modelPicker slot draws the model and the effort, which the
// dialog holds, and changes them with choose(). save and close report its buttons; close also reports Escape.
const { task, projects } = defineProps<{
  task: ScheduledTask | null;
  projects: readonly Project[];
  error: unknown;
  failures: number;
  isSaving: boolean;
}>();
const emit = defineEmits<{ save: [form: TaskForm]; close: [] }>();
defineSlots<{ modelPicker(props: { agent: TaskForm['agent']; choose: (agent: TaskForm['agent']) => void }): unknown }>();

const SCHEDULE_KINDS: ReadonlyArray<SelectOption<Schedule['kind']>> = [
  { value: 'weekly', label: text('scheduling.taskDialog.everyWeek') },
  { value: 'once', label: text('scheduling.taskDialog.once') },
];
const DAYS: ReadonlyArray<SelectOption<number>> = WEEK_DAYS.map(({ value, shortLabel }) => ({ value, label: shortLabel }));

// Shallow: the model picker tells the selection the user just picked from any other by its identity.
const form = shallowReactive(toTaskForm(task));
const places = computed(() => listRunPlaces(task, projects));

function chooseAgent(agent: TaskForm['agent']): void {
  form.agent = agent;
}
</script>

<template>
  <BaseDialog
    :open="true"
    :title="text(task ? 'scheduling.taskDialog.editTitle' : 'scheduling.taskDialog.newTitle')"
    is-form
    :is-busy="isSaving"
    @update:open="emit('close')"
    @submit="emit('save', { ...form })"
  >
    <BaseField :label="text('common.name')">
      <BaseTextInput v-model="form.name" required :placeholder="text('scheduling.taskDialog.namePlaceholder')" />
    </BaseField>
    <BaseField :label="text('scheduling.taskDialog.prompt')">
      <BaseTextarea v-model="form.prompt" required rows="5" :placeholder="text('scheduling.taskDialog.promptPlaceholder')" />
    </BaseField>
    <BaseField :label="text('scheduling.taskDialog.runIn')">
      <BaseSelect v-model="form.projectId" :options="places" />
    </BaseField>
    <BaseRadioGroup v-model="form.scheduleKind" :legend="text('scheduling.taskDialog.when')" :options="SCHEDULE_KINDS">
      <div v-if="form.scheduleKind === 'weekly'" class="schedule-fields">
        <BaseCheckboxGroup v-model="form.days" :label="text('scheduling.taskDialog.days')" :options="DAYS" />
        <BaseInlineField :label="text('scheduling.taskDialog.at')">
          <BaseTextInput v-model="form.time" type="time" is-narrow />
        </BaseInlineField>
      </div>
      <div v-else class="schedule-fields">
        <BaseInlineField :label="text('scheduling.taskDialog.date')">
          <BaseTextInput v-model="form.date" type="datetime-local" is-narrow />
        </BaseInlineField>
      </div>
    </BaseRadioGroup>
    <BaseFieldset :legend="text('common.agent')" is-spaced>
      <slot name="modelPicker" :agent="form.agent" :choose="chooseAgent" />
    </BaseFieldset>
    <BaseCheckbox
      v-model="form.isAutoApproved"
      :label="text('scheduling.taskDialog.autoApprove')"
      :hint="text('scheduling.taskDialog.autoApproveHint')"
    />
    <BaseErrorMessage :key="failures" :error="error" />
    <template #footer>
      <BaseButton :label="text('common.cancel')" variant="quiet" size="regular" :is-busy="isSaving" @click="emit('close')" />
      <BaseButton
        :label="text(task ? 'common.save' : 'scheduling.taskDialog.create')"
        variant="primary"
        size="regular"
        type="submit"
        :is-busy="isSaving"
      />
    </template>
  </BaseDialog>
</template>
