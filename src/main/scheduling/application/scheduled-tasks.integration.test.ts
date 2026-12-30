import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it, mock } from 'node:test';
import { setImmediate, setTimeout } from 'node:timers/promises';
import { fetchModelCatalog } from '#main/agents/application/model-catalog.ts';
import type { AppNotification, Project, ScheduledTask } from '#shared/contract';
import { STOP_GRACE_MS } from '#main/shared/infrastructure/process-groups.ts';
import { UserFacingError, describeError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';
import {
  createFakeProgramRunner,
  createScriptedConfirmation,
  createTestCollection,
  createTestModelCatalogStore,
  createTestSettings,
  createTestSystem,
} from '#test-support/fakes.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createTestOpencode } from '#test-support/test-opencode.ts';
import { createTaskProcessRunner } from '../infrastructure/task-process-runner.ts';
import { deleteTask, runTask, startTaskScheduler, stopTasksOnQuit } from './scheduled-tasks.ts';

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
    savedModelCatalog: createTestModelCatalogStore(),
    opencode: {
      waitForDatabase: async () => {},
      listModels: async () => [
        { id: 'anthropic/claude-opus-4-5', name: 'Claude Opus 4.5', providerId: 'anthropic', variants: ['low', 'medium', 'high'] },
      ],
    },
    agentInstructions: { write: () => null },
    memoryFiles: { indexPath: () => path.join(directory, 'memories', 'MEMORY.md') },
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
  return { dependencies, startedTaskIds, startedRuns, shownNotifications, tasksPath: path.join(directory, 'tasks.json') };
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
      [{ kind: 'error', titleKey: 'notifications.taskInterrupted.title' }],
    );
  });

  it('starts even when it cannot read the tasks, so that the window opens, and runs them once their file is repaired', async (context) => {
    context.mock.timers.enable({ apis: ['setInterval'] });
    const warn = mock.method(console, 'warn', () => {});
    after(() => warn.mock.restore());
    const { dependencies, startedTaskIds, tasksPath } = setUpScheduler();
    const task = generateScheduledTask({ schedule: buildDueSchedule() });
    fs.writeFileSync(tasksPath, '[{ "id": ');

    const { timer } = startTaskScheduler(dependencies);
    const warnings = warn.mock.calls.map(({ arguments: [message, error] }) => ({ message, key: describeError(error).key }));
    context.mock.timers.tick(60_000);
    const startedMeanwhile = [...startedTaskIds];
    fs.writeFileSync(tasksPath, JSON.stringify([task]));
    context.mock.timers.tick(60_000);
    while (startedTaskIds.length === 0) await setTimeout(10);
    clearInterval(timer);

    assert.deepEqual(warnings, [
      { message: 'Could not mark the runs that devaim interrupted:', key: 'errors.files.unreadable' },
      { message: 'Could not run the tasks that are due:', key: 'errors.files.unreadable' },
    ]);
    assert.deepEqual({ startedMeanwhile, startedTaskIds }, { startedMeanwhile: [], startedTaskIds: [task.id] });
  });

  it('marks a due run whose project was deleted as failed, and notifies an error', async () => {
    const { dependencies, startedTaskIds } = setUpScheduler();
    const dueAt = new Date(Date.now() - 60 * 1000).toISOString();
    const task = generateScheduledTask({ schedule: { kind: 'once', at: dueAt }, projectId: 'deleted-project' });
    dependencies.tasks.insert(task);

    await runSchedulerOnce(dependencies);

    assert.deepEqual(startedTaskIds, []);
    const { status, scheduledFor } = dependencies.tasks.fetch(task.id).lastRun ?? {};
    assert.deepEqual({ status, scheduledFor }, { status: 'failed', scheduledFor: dueAt });
    assert.deepEqual(
      dependencies.notifications.fetchAll().map(({ kind, title }) => ({ kind, titleKey: title.key })),
      [{ kind: 'error', titleKey: 'notifications.taskFailed.title' }],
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
        { isWithinTheGrace: true, status: 'stopped', stopCause: 'quit', titleKeys: ['notifications.taskStopped.title'] },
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
      { isRunning: false, titleKeys: ['notifications.taskStopped.title'] },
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
        log: 'devaim did not run this task: anthropic/claude-opus-4-5 is turned off. Pick another model in the task, or turn its provider back on in Settings → Model providers.\n',
        notifications: [{ kind: 'error', titleKey: 'notifications.taskFailed.title' }],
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
        log: 'devaim did not run this task: opencode/big-pickle is one of the OpenCode free models, which are turned off. Pick another model in the task, or turn the free models on in Settings → Model providers.\n',
      },
    );
  });

  it('records a run on an unavailable model as failed and names the model in its log', async () => {
    const { dependencies } = setUpScheduler();
    const taskProcesses = createFakeProgramRunner('echo "OpenCode ran"');
    const task = generateScheduledTask({ model: 'ollama/qwen3:4b' });
    dependencies.tasks.insert(task);

    await runTask({ ...dependencies, taskProcesses }, task.id);

    const { status, logPath } = dependencies.tasks.fetch(task.id).lastRun ?? {};
    assert.deepEqual(
      { status, log: logPath ? taskProcesses.readLogTail(logPath) : null },
      {
        status: 'failed',
        log: 'devaim did not run this task: ollama/qwen3:4b is not available. Pick another model in the task.\n',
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
  it('waits for the models that OpenCode lists now to run on a model that the last run of devaim did not have', async () => {
    const { dependencies, startedTaskIds } = setUpScheduler();
    const lastModel = { id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai', variants: [] };
    await fetchModelCatalog({ ...dependencies, opencode: { listModels: async () => [lastModel] } }, { refresh: false });
    const { listModels } = dependencies.opencode;
    dependencies.opencode.listModels = (configContent) => setImmediate().then(() => listModels(configContent));
    const task = generateScheduledTask({ model: 'anthropic/claude-opus-4-5' });
    dependencies.tasks.insert(task);

    await runTask(dependencies, task.id);

    assert.deepEqual(startedTaskIds, [task.id]);
  });

  it('runs without an effort that the model no longer offers in OpenCode 2, and says so in the log', async () => {
    const { dependencies, startedRuns } = setUpScheduler();
    const task = generateScheduledTask({ name: 'Monday release', model: 'anthropic/claude-opus-4-5', variant: 'max' });
    dependencies.tasks.insert(task);

    await runTask(dependencies, task.id);

    assert.deepEqual(
      startedRuns.map(({ args, notice }) => ({ model: args[args.indexOf('--model') + 1], notice: notice?.key })),
      [{ model: 'anthropic/claude-opus-4-5', notice: 'scheduling.tasks.effortDropped' }],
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

  it('runs the task on a new OpenCode database once the private server that starts with it has set it up', async () => {
    const { dependencies } = setUpScheduler();
    const binaryPath = path.join(FAKE_BIN_DIRECTORY, 'opencode');
    const opencodeVariables = { XDG_CONFIG_HOME: createTemporaryDirectory(), DEVAIM_FAKE_OPENCODE_DATA: createTemporaryDirectory() };
    const opencode = createTestOpencode({ binaryPath, homedir: createTemporaryDirectory(), environment: () => opencodeVariables });
    const logDirectory = createTemporaryDirectory();
    const taskProcesses = createTaskProcessRunner({
      binaryPath,
      logDirectory: () => logDirectory,
      environment: () => opencodeVariables,
      fetchLanguage: () => 'en',
    });
    after(() => taskProcesses.close());
    const task = generateScheduledTask();
    dependencies.tasks.insert(task);

    const [models] = await Promise.all([opencode.listModels('{}'), runTask({ ...dependencies, opencode, taskProcesses }, task.id)]);

    while (taskProcesses.isRunning(task.id)) await setTimeout(50);
    assert.deepEqual(
      { modelCount: models.length, status: dependencies.tasks.fetch(task.id).lastRun?.status },
      { modelCount: 2, status: 'succeeded' },
    );
  });

  it('refuses to run a task while devaim quits, with a message the user can read', async () => {
    const { dependencies } = setUpScheduler();
    const taskProcesses = createFakeProgramRunner('exec sleep 60');
    const task = generateScheduledTask();
    dependencies.tasks.insert(task);
    await taskProcesses.close();

    const act = () => runTask({ ...dependencies, taskProcesses }, task.id);

    await assert.rejects(act, new UserFacingError('errors.scheduling.quitting'));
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
        notifications: [{ kind: 'scheduled-task', titleKey: 'notifications.taskStopped.title' }],
        shownNotifications: [],
      },
    );
  });
});

describe('deleteTask', () => {
  it('stops the run of the task without waiting for its end, and says nothing once it ends', async () => {
    const { dependencies } = setUpScheduler();
    const taskProcesses = createFakeProgramRunner('exec sleep 60');
    const events: string[] = [];
    const deletingDependencies = { ...dependencies, taskProcesses, notify: (event: string) => events.push(event) };
    const task = generateScheduledTask();
    dependencies.tasks.insert(task);
    await runTask(deletingDependencies, task.id);
    const eventsOfTheStart = events.splice(0);
    const logPath = dependencies.tasks.fetch(task.id).lastRun?.logPath ?? '';

    const isDeleted = await deleteTask(deletingDependencies, task.id);
    const isStillEnding = taskProcesses.isRunning(task.id);
    // Waits for the stop that the deletion started. Without one, the log would say that devaim quit.
    await taskProcesses.close();

    assert.deepEqual(
      { eventsOfTheStart, isDeleted, isStillEnding, log: taskProcesses.readLogTail(logPath), tasks: dependencies.tasks.fetchAll(), events },
      {
        eventsOfTheStart: ['taskUpdated'],
        isDeleted: true,
        isStillEnding: true,
        log: '\nStopped to delete the task.\n',
        tasks: [],
        events: [],
      },
    );
  });

  it('stops a run that starts while devaim asks to confirm the deletion', async () => {
    const { dependencies } = setUpScheduler();
    const taskProcesses = createFakeProgramRunner('exec sleep 60');
    const task = generateScheduledTask();
    dependencies.tasks.insert(task);
    let logPath = '';
    const confirm = async () => {
      await runTask({ ...dependencies, taskProcesses }, task.id);
      logPath = dependencies.tasks.fetch(task.id).lastRun?.logPath ?? '';
      return true;
    };

    await deleteTask({ ...dependencies, taskProcesses, confirmation: { confirm } }, task.id);
    await taskProcesses.close();

    assert.equal(taskProcesses.readLogTail(logPath), '\nStopped to delete the task.\n');
  });

  itParam(
    'never starts, nor records, the run of a task deleted while devaim ${value.step}',
    [
      { step: 'waits for the database of OpenCode', model: null },
      { step: 'looks for a model that is not available', model: 'ollama/qwen3:4b' },
    ],
    async ({ model }) => {
      const { dependencies } = setUpScheduler();
      const taskProcesses = createFakeProgramRunner('exec sleep 60');
      const { promise: waiting, resolve: startWaiting } = Promise.withResolvers<void>();
      const { promise: ready, resolve: getReady } = Promise.withResolvers<void>();
      const wait = () => {
        startWaiting();
        return ready;
      };
      const opencode = { waitForDatabase: wait, listModels: () => wait().then(() => []) } as unknown as TaskDependencies['opencode'];
      const deletingDependencies = { ...dependencies, taskProcesses, opencode };
      const task = generateScheduledTask({ model });
      dependencies.tasks.insert(task);
      const starting = runTask(deletingDependencies, task.id);
      await waiting;

      await deleteTask(deletingDependencies, task.id);
      getReady();
      await starting;

      assert.deepEqual(
        { isRunning: taskProcesses.isRunning(task.id), titleKeys: listNotificationTitleKeys(dependencies) },
        { isRunning: false, titleKeys: [] },
      );
    },
  );

  itParam(
    'asks to confirm the deletion of a task that ${value.state}, and says that its run stops: ${value.saysThatTheRunStops}',
    [
      { state: 'runs', runningTaskIds: ['task-to-delete'], saysThatTheRunStops: true },
      { state: 'does not run while another one does', runningTaskIds: ['other-task'], saysThatTheRunStops: false },
    ],
    async ({ runningTaskIds, saysThatTheRunStops }) => {
      const { dependencies } = setUpScheduler({ runningTaskIds });
      const confirmation = createScriptedConfirmation([false]);
      dependencies.tasks.insert(generateScheduledTask({ id: 'task-to-delete' }));

      await deleteTask({ ...dependencies, confirmation }, 'task-to-delete');

      assert.deepEqual(
        confirmation.requests.map(({ message, details }) => ({ messageKey: message.key, details })),
        [{ messageKey: 'scheduling.tasks.deleteConfirm', details: saysThatTheRunStops ? [text('scheduling.tasks.deleteStopsRun')] : [] }],
      );
    },
  );

  it('leaves the task and its run alone when the user does not confirm', async () => {
    const { dependencies } = setUpScheduler();
    const taskProcesses = createFakeProgramRunner('exec sleep 60');
    const task = generateScheduledTask();
    dependencies.tasks.insert(task);
    await runTask({ ...dependencies, taskProcesses }, task.id);

    const isDeleted = await deleteTask({ ...dependencies, taskProcesses, confirmation: createScriptedConfirmation([false]) }, task.id);
    // The quit is what stops the run, unless something else did before.
    await taskProcesses.close();

    assert.deepEqual(
      { isDeleted, stopCause: dependencies.tasks.fetch(task.id).lastRun?.stopCause },
      { isDeleted: false, stopCause: 'quit' },
    );
  });
});

function listNotificationTitleKeys(dependencies: TaskDependencies): string[] {
  return dependencies.notifications.fetchAll().map(({ title }) => title.key);
}
