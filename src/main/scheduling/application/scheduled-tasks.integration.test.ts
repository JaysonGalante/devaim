import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { AppNotification, Project, ScheduledTask } from '#shared/contract';
import { createScriptedConfirmation, createTestCollection, createTestSettings, createTestSystem } from '#test-support/fakes.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { runTask, startTaskScheduler } from './scheduled-tasks.ts';

type TaskDependencies = Parameters<typeof startTaskScheduler>[0];

function setUpScheduler({ runningTaskIds = [] as string[] } = {}) {
  const directory = createTemporaryDirectory();
  const startedTaskIds: string[] = [];
  const startedRuns: Array<{ args: string[]; notice: { key: string } | null }> = [];
  const dependencies = {
    settings: createTestSettings(directory),
    tasks: createTestCollection<ScheduledTask>(directory, 'task'),
    projects: createTestCollection<Project>(directory, 'project'),
    notifications: createTestCollection<AppNotification>(directory, 'notification'),
    desktopNotifier: { isWindowFocused: () => false, show: () => {} },
    notify: () => {},
    confirmation: createScriptedConfirmation(),
    system: createTestSystem(),
    localModels: { baseUrl: 'http://127.0.0.1:11434', isRunning: async () => false, listModels: async () => [] },
    opencode: {
      listModels: async () => [
        { id: 'anthropic/claude-opus-4-5', name: 'Claude Opus 4.5', providerId: 'anthropic', variants: ['low', 'medium', 'high'] },
      ],
    },
    agentInstructions: { write: () => null },
    agentEventPluginUrl: 'file:///plugins/devaim-agent-events.js',
    taskProcesses: {
      isRunning: (taskId: string) => runningTaskIds.includes(taskId),
      start: ({ taskId, args, notice }: { taskId: string; args: string[]; notice: { key: string } | null }) => {
        startedTaskIds.push(taskId);
        startedRuns.push({ args, notice });
      },
      buildLogPath: (taskId: string) => `${directory}/${taskId}.log`,
      readLogTail: () => null,
    },
  } as unknown as TaskDependencies;
  return { dependencies, startedTaskIds, startedRuns };
}

async function runSchedulerOnce(dependencies: TaskDependencies): Promise<void> {
  clearInterval(startTaskScheduler(dependencies));
  await setImmediate();
}

function buildDueSchedule(): ScheduledTask['schedule'] {
  return { kind: 'once', at: new Date(Date.now() - 60 * 1000).toISOString() };
}

describe('startTaskScheduler', () => {
  it('marks a run cut off by a quit as interrupted, and notifies an error', async () => {
    const { dependencies } = setUpScheduler();
    const task = generateScheduledTask({ isEnabled: false, lastRun: { status: 'running', startedAt: '2026-12-13T09:00:00.000Z' } });
    dependencies.tasks.insert(task);

    await runSchedulerOnce(dependencies);

    assert.equal(dependencies.tasks.fetch(task.id).lastRun?.status, 'interrupted');
    assert.deepEqual(
      dependencies.notifications.fetchAll().map(({ kind, title }) => ({ kind, titleKey: title.key })),
      [{ kind: 'error', titleKey: 'Scheduled task interrupted' }],
    );
  });

  it('marks a due run whose project was deleted as failed, and notifies an error', async () => {
    const { dependencies, startedTaskIds } = setUpScheduler();
    const task = generateScheduledTask({ schedule: buildDueSchedule(), projectId: 'deleted-project' });
    dependencies.tasks.insert(task);

    await runSchedulerOnce(dependencies);

    assert.deepEqual(startedTaskIds, []);
    assert.equal(dependencies.tasks.fetch(task.id).lastRun?.status, 'failed');
    assert.deepEqual(
      dependencies.notifications.fetchAll().map(({ kind, title }) => ({ kind, titleKey: title.key })),
      [{ kind: 'error', titleKey: 'Scheduled task failed' }],
    );
  });

  it('leaves a run in progress alone when the task is due again', async () => {
    const task = generateScheduledTask({
      schedule: buildDueSchedule(),
      lastRun: { status: 'running', startedAt: '2026-12-13T09:00:00.000Z' },
    });
    const { dependencies } = setUpScheduler({ runningTaskIds: [task.id] });
    dependencies.tasks.insert(task);

    await runSchedulerOnce(dependencies);

    assert.equal(dependencies.tasks.fetch(task.id).lastRun?.status, 'running');
    assert.deepEqual(dependencies.notifications.fetchAll(), []);
  });
});

describe('runTask', () => {
  it('runs without an effort that the model no longer offers in OpenCode 2, and says so in the log', async () => {
    const { dependencies, startedRuns } = setUpScheduler();
    const task = generateScheduledTask({ name: 'Monday release', model: 'anthropic/claude-opus-4-5', variant: 'max' });
    dependencies.tasks.insert(task);

    await runTask(dependencies, task.id);

    assert.deepEqual(
      startedRuns.map(({ args, notice }) => ({ model: args[args.indexOf('--model') + 1], notice: notice?.key })),
      [{ model: 'anthropic/claude-opus-4-5', notice: 'devaim ran this task without the effort {variant}, which {model} does not offer.' }],
    );
  });
});
