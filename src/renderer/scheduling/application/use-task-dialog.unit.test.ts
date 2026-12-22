import { describe, expect, it, vi } from 'vitest';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { InvokeApi, TaskView } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateTaskView } from '#test-support/generators/scheduled-task.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { type TaskForm, toTaskForm } from '../domain/task-form.ts';
import { tasksQuery } from './queries.ts';
import { useTaskDialog } from './use-task-dialog.ts';

const PROJECT = generateProject();
const GPT = generateModelInfo({ variants: ['low'] });
const TASK = generateTaskView({ model: GPT.id, variant: 'low' });
const FORM: TaskForm = { ...toTaskForm(null), name: 'Monday release', prompt: 'List the flags.' };

// The dialog on the task given, once the models are listed, with the tasks read by the screen behind it.
async function setUpDialog({ task = null, ...calls }: { task?: TaskView | null } & Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim({ listModels: () => Promise.resolve(generateModelList({ models: [GPT] })), ...calls });
  const app = createScreenApp({ devaim });
  const { queryClient } = app.data;
  queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  queryClient.setQueryData(tasksQuery(devaim).queryKey, [TASK]);
  const onSaved = vi.fn();
  const current = { task };
  const dialog = await app.mountComposable(() => useTaskDialog(() => current.task, { onSaved }));
  await vi.waitFor(() => {
    expect(dialog.modelList.value.areModelsListed).toBe(true);
  });
  return { devaim, dialog, current, onSaved, readTasks: () => queryClient.getQueryData(tasksQuery(devaim).queryKey) };
}

describe('useTaskDialog', () => {
  it('creates a task, writes it into the tasks, then tells that it is saved', async () => {
    const created = generateTaskView({ name: 'Monday release' });
    const { devaim, dialog, onSaved, readTasks } = await setUpDialog({ createTask: () => Promise.resolve(created) });

    await dialog.save(FORM);

    expect({
      calls: devaim.createTask.mock.calls,
      tasks: readTasks(),
      saves: onSaved.mock.calls.length,
      error: dialog.error.value,
    }).toEqual({
      calls: [
        [
          {
            name: 'Monday release',
            prompt: 'List the flags.',
            projectId: null,
            schedule: { kind: 'weekly', days: [1], time: '12:00' },
            model: null,
            variant: null,
            isAutoApproved: false,
            isEnabled: true,
          },
        ],
      ],
      tasks: [TASK, created],
      saves: 1,
      error: null,
    });
  });

  it('saves a task with its state of the moment, not the one it had as the dialog opened', async () => {
    const { devaim, dialog, current, readTasks } = await setUpDialog({
      task: TASK,
      updateTask: (_, changes) => Promise.resolve({ ...TASK, ...changes }),
    });

    current.task = { ...TASK, isEnabled: false };
    await dialog.save({ ...toTaskForm(TASK), name: 'Renamed' });

    expect({ taskId: devaim.updateTask.mock.calls[0]?.[0], tasks: readTasks() }).toEqual({
      taskId: TASK.id,
      tasks: [{ ...TASK, name: 'Renamed', isEnabled: false }],
    });
  });

  it('leaves out an effort that the model does not offer, as the dialog shows it', async () => {
    const { devaim, dialog } = await setUpDialog({ createTask: () => Promise.resolve(TASK) });

    await dialog.save({ ...FORM, agent: { model: GPT.id, variant: 'max' } });

    expect(devaim.createTask.mock.calls[0]?.[0]).toMatchObject({ model: GPT.id, variant: null });
  });

  it('says what the user has to fill in, each time, and calls nothing', async () => {
    const { devaim, dialog, onSaved } = await setUpDialog();

    await dialog.save({ ...FORM, days: [] });
    await dialog.save({ ...FORM, days: [] });

    expect({ error: dialog.error.value, failures: dialog.failures.value, isSaving: dialog.isSaving.value }).toEqual({
      error: new UserFacingError('scheduling.taskDialog.missingDay'),
      failures: 2,
      isSaving: false,
    });
    expect([devaim.createTask, devaim.updateTask, onSaved].map((call) => call.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('saves once for two clicks, and says why the save failed until the next one starts', async () => {
    const { call: createTask, answers } = answerWhenTold<Parameters<InvokeApi['createTask']>, TaskView>();
    const { devaim, dialog, onSaved } = await setUpDialog({ createTask, listTasks: () => Promise.resolve([TASK]) });

    const saves = [dialog.save(FORM), dialog.save(FORM)];
    const isSavingWhileAsked = dialog.isSaving.value;
    answers[0]?.reject(new Error('Disk full'));
    await Promise.all(saves);
    const failed = { calls: devaim.createTask.mock.calls.length, error: dialog.error.value, isSaving: dialog.isSaving.value };
    const next = dialog.save(FORM);
    const errorWhileNextRuns = dialog.error.value;
    answers[1]?.resolve(TASK);
    await next;

    expect({ isSavingWhileAsked, failed, errorWhileNextRuns, saved: onSaved.mock.calls.length }).toEqual({
      isSavingWhileAsked: true,
      failed: { calls: 1, error: new Error('Disk full'), isSaving: false },
      errorWhileNextRuns: null,
      saved: 1,
    });
  });
});
