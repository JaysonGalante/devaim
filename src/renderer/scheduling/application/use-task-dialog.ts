import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef } from 'vue';
import { describeModelChoices, useModelList } from '#renderer/agents/index.ts';
import { PROJECT_GATEWAY, projectsQuery } from '#renderer/projects/index.ts';
import type { ModelList, Project, ScheduledTask } from '#shared/contract';
import { type TaskForm, toTaskFields } from '../domain/task-form.ts';
import { SCHEDULING_GATEWAY } from './ports.ts';
import { createTask, updateTask } from './queries.ts';

export interface TaskDialogState {
  readonly projects: Readonly<Ref<readonly Project[]>>;
  readonly modelList: Readonly<Ref<ModelList>>;
  // What the user has to change before the task can be saved, or why the last save failed, until the next one starts.
  readonly error: Readonly<Ref<unknown>>;
  // How many saves failed, so that a screen reader says each failure, even in the same words.
  readonly failures: Readonly<Ref<number>>;
  readonly isSaving: Readonly<Ref<boolean>>;
  readonly save: (form: TaskForm) => Promise<void>;
}

// The dialog that creates a task, or edits the one getTask() gives, as the main process last told it. onSaved runs once
// the task is saved; the change wrote it into the tasks. A save is ignored while another one runs.
export function useTaskDialog(getTask: () => ScheduledTask | null, { onSaved }: { onSaved: () => void }): TaskDialogState {
  const scheduling = inject(SCHEDULING_GATEWAY);
  const projectGateway = inject(PROJECT_GATEWAY);
  if (!scheduling || !projectGateway)
    throw new Error('The scheduling and projects gateways are not provided: createRendererApp() provides them.');
  const data = { queryClient: useQueryClient(), scheduling };
  const { data: projects } = useQuery(projectsQuery(projectGateway));
  const modelList = useModelList();
  const error = shallowRef<unknown>(null);
  const failures = shallowRef(0);
  const isSaving = shallowRef(false);

  return {
    projects: computed(() => projects.value ?? []),
    modelList,
    error,
    failures,
    isSaving,
    save: async (form) => {
      if (isSaving.value) return;
      isSaving.value = true;
      error.value = null;
      try {
        const task = getTask();
        // The model without an effort that it does not offer, as the dialog shows it.
        const agent = describeModelChoices(form.agent, modelList.value).selection;
        const fields = toTaskFields({ ...form, agent }, { task, now: new Date() });
        await (task ? updateTask(data, task.id, fields) : createTask(data, fields));
        onSaved();
      } catch (failure) {
        error.value = failure;
        failures.value += 1;
      } finally {
        isSaving.value = false;
      }
    },
  };
}
