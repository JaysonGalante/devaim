import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { AppNotification, Project, ScheduledTask } from '#shared/contract';
import { STOP_GRACE_MS } from '#main/shared/infrastructure/process-groups.ts';
import { UserFacingError } from '#shared/errors.ts';
import {
  createFakeProgramRunner,
  createScriptedConfirmation,
  createTestCollection,
  createTestSettings,
  createTestSystem,
} from '#test-support/fakes.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { runTask, startTaskScheduler, stopTasksOnQuit } from './scheduled-tasks.ts';

type TaskDependencies = Parameters<typeof startTaskScheduler>[0];

const QUIT_MARGIN_MS = 500;
const QUIT_TEST_TIMEOUT_MS = 10_000;

function setUpScheduler({ runningTaskIds = [] as string[] } = {}) {
  const directory = createTemporaryDirectory();
  const startedTaskIds: string[] = [];
  const startedRuns: Array<{ args: string[]; notice: { key: string } | null }> = [];
  const shownNotifications: AppNotification[] = [];
  const dependencies = {
    settings: createTestSettings(directory, { repoPath: directory }),
    tasks: createTestCollection<ScheduledTask>(directory, 'task'),
    projects: createTestCollection<Project>(directory, 'project'),
    notifications: createTestCollection<AppNotification>(directory, 'notification'),
    desktopNotifier: { isWindowFocused: () => false, show: (notification: AppNotification) => shownNotifications.push(notification) },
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
  return { dependencies, startedTaskIds, startedRuns, shownNotifications };
}

async function runSchedulerOnce(dependencies: TaskDependencies): Promise<void> {
  clearInterval(startTaskScheduler(dependencies).timer);
  await setImmediate();
}

function buildDueSchedule(): ScheduledTask['schedule'] {
  return { kind: 'once', at: new Date(Date.now() - 60 * 1000).toISOString() };
}

describe('startTaskScheduler', () => {
  it('marks a run cut off by a crash of devaim as interrupted, and notifies an error', async () => {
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

  it('records a due run that starts while devaim quits as stopped by the quit, not as failed', async () => {
    const { dependencies } = setUpScheduler();
    const quittingDependencies = { ...dependencies, taskProcesses: createFakeProgramRunner('exec sleep 60') };
    const task = generateScheduledTask({ schedule: buildDueSchedule() });
    dependencies.tasks.insert(task);
    const scheduler = startTaskScheduler(quittingDependencies);

    await stopTasksOnQuit(quittingDependencies, scheduler);

    const { status, stopCause } = dependencies.tasks.fetch(task.id).lastRun ?? {};
    assert.deepEqual(
      { status, stopCause, notificationKinds: dependencies.notifications.fetchAll().map(({ kind }) => kind) },
      { status: 'stopped', stopCause: 'quit', notificationKinds: ['scheduled-task'] },
    );
  });

  it(
    'quits within the grace when a due run never gets ready, and records it as stopped by the quit',
    { timeout: QUIT_TEST_TIMEOUT_MS },
    async () => {
      const { dependencies } = setUpScheduler();
      const quittingDependencies = {
        ...dependencies,
        localModels: { ...dependencies.localModels, isRunning: () => new Promise<boolean>(() => {}) },
        taskProcesses: createFakeProgramRunner('exec sleep 60'),
      };
      const task = generateScheduledTask({ schedule: buildDueSchedule() });
      dependencies.tasks.insert(task);
      const scheduler = startTaskScheduler(quittingDependencies);

      const quitStartedAt = performance.now();
      await stopTasksOnQuit(quittingDependencies, scheduler);
      const quitMs = performance.now() - quitStartedAt;

      const { status, stopCause } = dependencies.tasks.fetch(task.id).lastRun ?? {};
      assert.deepEqual(
        {
          isWithinTheGrace: quitMs < STOP_GRACE_MS + QUIT_MARGIN_MS,
          status,
          stopCause,
          titleKeys: listNotificationTitleKeys(dependencies),
        },
        { isWithinTheGrace: true, status: 'stopped', stopCause: 'quit', titleKeys: ['Scheduled task stopped'] },
      );
    },
  );

  it('records a due run that gets ready after the quit only once, and never starts it', { timeout: QUIT_TEST_TIMEOUT_MS }, async () => {
    const { dependencies } = setUpScheduler();
    const ollamaCheck = Promise.withResolvers<boolean>();
    const quittingDependencies = {
      ...dependencies,
      localModels: { ...dependencies.localModels, isRunning: () => ollamaCheck.promise },
      taskProcesses: createFakeProgramRunner('exec sleep 60'),
    };
    const task = generateScheduledTask({ schedule: buildDueSchedule() });
    dependencies.tasks.insert(task);
    await stopTasksOnQuit(quittingDependencies, startTaskScheduler(quittingDependencies));

    ollamaCheck.resolve(false);
    await setImmediate();

    assert.deepEqual(
      { isRunning: quittingDependencies.taskProcesses.isRunning(task.id), titleKeys: listNotificationTitleKeys(dependencies) },
      { isRunning: false, titleKeys: ['Scheduled task stopped'] },
    );
  });

  it('records a due run on a model turned off as failed, says why in its log, and never starts OpenCode', async () => {
    const { dependencies } = setUpScheduler();
    const taskProcesses = createFakeProgramRunner('echo "OpenCode ran"');
    dependencies.settings.saveDisabledProviderIds(['anthropic']);
    const task = generateScheduledTask({ schedule: buildDueSchedule(), model: 'anthropic/claude-opus-4-5' });
    dependencies.tasks.insert(task);

    await runSchedulerOnce({ ...dependencies, taskProcesses });

    const { status, logPath } = dependencies.tasks.fetch(task.id).lastRun ?? {};
    assert.deepEqual(
      {
        status,
        log: logPath ? taskProcesses.readLogTail(logPath) : null,
        notifications: dependencies.notifications.fetchAll().map(({ kind, title }) => ({ kind, titleKey: title.key })),
      },
      {
        status: 'failed',
        log: 'devaim did not run this task: {model} is turned off. Pick another model in the task, or turn its provider back on in Settings → Model providers.\n',
        notifications: [{ kind: 'error', titleKey: 'Scheduled task failed' }],
      },
    );
  });

  it('records a run on a free model of OpenCode as failed while the free models are off, and says why in its log', async () => {
    const { dependencies } = setUpScheduler();
    const taskProcesses = createFakeProgramRunner('echo "OpenCode ran"');
    dependencies.settings.update({ areFreeModelsEnabled: false });
    const task = generateScheduledTask({ model: 'opencode/big-pickle' });
    dependencies.tasks.insert(task);

    await runTask({ ...dependencies, taskProcesses }, task.id);

    const { status, logPath } = dependencies.tasks.fetch(task.id).lastRun ?? {};
    assert.deepEqual(
      { status, log: logPath ? taskProcesses.readLogTail(logPath) : null },
      {
        status: 'failed',
        log: 'devaim did not run this task: {model} is one of the OpenCode free models, which are turned off. Pick another model in the task, or turn the free models on in Settings → Model providers.\n',
      },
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

  it('records a run that devaim stops as stopped, without a notification', async () => {
    const { dependencies } = setUpScheduler();
    const taskProcesses = createFakeProgramRunner('exec sleep 60');
    const task = generateScheduledTask();
    dependencies.tasks.insert(task);
    await runTask({ ...dependencies, taskProcesses }, task.id);

    await taskProcesses.stop(task.id, 'project-deletion');

    assert.deepEqual(
      { status: dependencies.tasks.fetch(task.id).lastRun?.status, notifications: dependencies.notifications.fetchAll() },
      { status: 'stopped', notifications: [] },
    );
  });

  it('refuses to run a task while devaim quits, with a message the user can read', async () => {
    const { dependencies } = setUpScheduler();
    const taskProcesses = createFakeProgramRunner('exec sleep 60');
    const task = generateScheduledTask();
    dependencies.tasks.insert(task);
    await taskProcesses.close();

    const act = () => runTask({ ...dependencies, taskProcesses }, task.id);

    await assert.rejects(act, new UserFacingError('devaim is quitting: the task does not start.'));
  });

  it('records a run stopped by the quit, and notifies it in the bell only, not on the desktop', async () => {
    const { dependencies, shownNotifications } = setUpScheduler();
    const taskProcesses = createFakeProgramRunner('exec sleep 60');
    const task = generateScheduledTask();
    dependencies.tasks.insert(task);
    await runTask({ ...dependencies, taskProcesses }, task.id);

    await taskProcesses.close();

    const { status, stopCause } = dependencies.tasks.fetch(task.id).lastRun ?? {};
    assert.deepEqual(
      {
        status,
        stopCause,
        notifications: dependencies.notifications.fetchAll().map(({ kind, title }) => ({ kind, titleKey: title.key })),
        shownNotifications,
      },
      {
        status: 'stopped',
        stopCause: 'quit',
        notifications: [{ kind: 'scheduled-task', titleKey: 'Scheduled task stopped' }],
        shownNotifications: [],
      },
    );
  });
});

function listNotificationTitleKeys(dependencies: TaskDependencies): string[] {
  return dependencies.notifications.fetchAll().map(({ title }) => title.key);
}
