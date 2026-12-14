import crypto from 'node:crypto';
import { type AgentConfigDependencies, buildSharedConfigContent } from '#main/agents/application/agent-config.ts';
import { fetchModelCatalog, findTurnedOffSwitchNow } from '#main/agents/application/agent-services.ts';
import { isVariantOffered } from '#main/agents/domain/model-catalog.ts';
import { type NotificationDependencies, createNotification, notifyUser } from '#main/notifications/application/notify-user.ts';
import { buildScheduledRunNotificationDraft } from '#main/notifications/domain/notification.ts';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { Collection } from '#main/shared/infrastructure/json-collection.ts';
import { STOP_GRACE_MS } from '#main/shared/infrastructure/process-groups.ts';
import type { Notify } from '#main/terminals/application/project-terminals.ts';
import type { ScheduledTask, TaskFields, TaskStopCause, TaskView } from '#shared/contract';
import { type TranslatableText, UserFacingError, text } from '#shared/errors.ts';
import type { TurnedOffSwitch } from '#shared/turned-off-models.ts';
import { assertTaskFields, buildRunArgs, buildScheduledTask, buildTaskView, findDueRun, isRescheduled } from '../domain/scheduled-task.ts';
import { QuitInProgressError } from './quit-in-progress-error.ts';

const CHECK_INTERVAL_MS = 30 * 1000;

export type TaskRepository = Collection<ScheduledTask>;

export interface TaskScheduler {
  timer: NodeJS.Timeout;
  startingRuns: Map<Promise<void>, StartingRun>;
}

interface StartingRun {
  taskId: string;
  scheduledFor: string;
}

export interface TaskProcessRunner {
  isRunning(taskId: string): boolean;
  start(
    request: { taskId: string; args: string[]; cwd: string; configContent: string; logPath: string; notice: TranslatableText | null },
    onFinish: (end: { exitCode: number | null; errorMessage?: string; stopCause: TaskStopCause | null }) => void,
  ): void;
  stop(taskId: string, cause: TaskStopCause): Promise<void>;
  close(): Promise<void>;
  buildLogPath(taskId: string, startedAt: string): string;
  writeLog(logPath: string, line: TranslatableText): void;
  readLogTail(logPath: string): string | null;
}

interface TaskDependencies extends AgentConfigDependencies, NotificationDependencies {
  tasks: TaskRepository;
  projects: ProjectRepository;
  taskProcesses: TaskProcessRunner;
  confirmation: Confirmation;
  notify: Notify;
}

export function listTasks({ tasks }: TaskDependencies): TaskView[] {
  return tasks.fetchAll().map((task) => buildTaskView(task, new Date()));
}

export function createTask({ tasks }: TaskDependencies, fields: TaskFields): TaskView {
  const task = buildScheduledTask(fields, { id: crypto.randomUUID(), now: new Date() });
  tasks.insert(task);
  return buildTaskView(task, new Date());
}

export function updateTask({ tasks }: TaskDependencies, taskId: string, changes: Partial<TaskFields>): TaskView {
  assertTaskFields(changes);
  const task = tasks.update(taskId, { ...changes, ...(isRescheduled(changes) && { lastScheduledFor: new Date().toISOString() }) });
  return buildTaskView(task, new Date());
}

export async function deleteTask({ tasks, confirmation }: TaskDependencies, taskId: string): Promise<boolean> {
  const task = tasks.fetch(taskId);
  const isConfirmed = await confirmation.confirm({
    message: text('Delete the scheduled task "{name}"?', { name: task.name }),
    confirmLabel: text('Delete task'),
  });
  if (isConfirmed) tasks.remove(taskId);
  return isConfirmed;
}

export async function runTask(dependencies: TaskDependencies, taskId: string): Promise<void> {
  const { tasks, projects, taskProcesses, settings } = dependencies;
  if (taskProcesses.isRunning(taskId)) throw new UserFacingError('This task is already running.');
  const task = tasks.fetch(taskId);
  const startedAt = new Date().toISOString();
  const logPath = taskProcesses.buildLogPath(taskId, startedAt);
  const turnedOffSwitch = task.model ? await findTurnedOffSwitchNow(dependencies, task.model) : null;
  if (task.model && turnedOffSwitch) {
    recordRunOnTurnedOffModel(dependencies, task.id, { model: task.model, turnedOffSwitch, startedAt, logPath });
    return;
  }
  const configContent = await buildSharedConfigContent(dependencies);
  const { variant, notice } = await findRunVariant(dependencies, task);
  const cwd = task.projectId ? projects.fetch(task.projectId).worktreePath : settings.fetch().repoPath;

  taskProcesses.start(
    { taskId, args: buildRunArgs({ ...task, variant }), cwd, configContent, logPath, notice },
    ({ exitCode, errorMessage, stopCause }) => {
      const status = stopCause ? 'stopped' : errorMessage || exitCode !== 0 ? 'failed' : 'succeeded';
      const finishedTask = tasks.update(taskId, {
        lastRun: { status, ...(stopCause && { stopCause }), startedAt, finishedAt: new Date().toISOString(), exitCode, logPath },
      });
      notifyTask(dependencies, finishedTask);
      notifyUserOfRunEnd(dependencies, finishedTask);
    },
  );
  notifyTask(dependencies, tasks.update(taskId, { lastRun: { status: 'running', startedAt, logPath } }));
}

export function readTaskLog({ tasks, taskProcesses }: TaskDependencies, taskId: string): string | null {
  const logPath = tasks.fetch(taskId).lastRun?.logPath;
  return logPath ? taskProcesses.readLogTail(logPath) : null;
}

export function startTaskScheduler(dependencies: TaskDependencies): TaskScheduler {
  markInterruptedRuns(dependencies);
  const startingRuns = new Map<Promise<void>, StartingRun>();
  const check = () => runDueTasks(dependencies, startingRuns);
  check();
  return { timer: setInterval(check, CHECK_INTERVAL_MS), startingRuns };
}

export async function stopTasksOnQuit(dependencies: TaskDependencies, { timer, startingRuns }: TaskScheduler): Promise<void> {
  clearInterval(timer);
  await Promise.all([dependencies.taskProcesses.close(), stopStartingRuns(dependencies, startingRuns)]);
}

export async function stopTasksOnProjectDeletion(
  { tasks, taskProcesses }: { tasks: Pick<TaskRepository, 'fetchAll'>; taskProcesses: Pick<TaskProcessRunner, 'stop'> },
  projectIds: string[],
): Promise<void> {
  const projectTasks = tasks.fetchAll().filter((task) => task.projectId !== null && projectIds.includes(task.projectId));
  await Promise.all(projectTasks.map((task) => taskProcesses.stop(task.id, 'project-deletion')));
}

async function findRunVariant(
  dependencies: TaskDependencies,
  { model, variant }: ScheduledTask,
): Promise<{ variant: string | null; notice: TranslatableText | null }> {
  if (!model || !variant) return { variant, notice: null };
  const models = await fetchModelCatalog(dependencies, { refresh: false }).catch(() => []);
  if (isVariantOffered(models, model, variant)) return { variant, notice: null };
  return {
    variant: null,
    notice: text('devaim ran this task without the effort {variant}, which {model} does not offer.', { variant, model }),
  };
}

function recordRunOnTurnedOffModel(
  dependencies: TaskDependencies,
  taskId: string,
  { model, turnedOffSwitch, startedAt, logPath }: { model: string; turnedOffSwitch: TurnedOffSwitch; startedAt: string; logPath: string },
): void {
  dependencies.taskProcesses.writeLog(
    logPath,
    turnedOffSwitch.kind === 'provider'
      ? text(
          'devaim did not run this task: {model} is turned off. Pick another model in the task, or turn its provider back on in Settings → Model providers.',
          { model },
        )
      : text(
          'devaim did not run this task: {model} is one of the OpenCode free models, which are turned off. Pick another model in the task, or turn the free models on in Settings → Model providers.',
          { model },
        ),
  );
  const failedTask = dependencies.tasks.update(taskId, {
    lastRun: { status: 'failed', startedAt, finishedAt: new Date().toISOString(), exitCode: null, logPath },
  });
  notifyTask(dependencies, failedTask);
  notifyUserOfRunEnd(dependencies, failedTask);
}

function runDueTasks(dependencies: TaskDependencies, startingRuns: Map<Promise<void>, StartingRun>): void {
  const now = new Date();
  for (const task of dependencies.tasks.fetchAll()) {
    const dueRun = findDueRun(task, now);
    if (!dueRun) continue;
    const scheduledFor = dueRun.dueRunAt.toISOString();
    const scheduledTask = dependencies.tasks.update(task.id, {
      lastScheduledFor: scheduledFor,
      ...(task.schedule.kind === 'once' && { isEnabled: false }),
      ...(dueRun.isMissed && { lastRun: { status: 'missed', scheduledFor } }),
    });
    notifyTask(dependencies, scheduledTask);
    if (dueRun.isMissed) {
      notifyUserOfRunEnd(dependencies, scheduledTask);
    } else {
      const startingRun = { taskId: task.id, scheduledFor };
      const starting = runTask(dependencies, task.id)
        .catch((error: unknown) => {
          if (startingRuns.has(starting)) recordRunThatDidNotStart(dependencies, startingRun, error);
        })
        .finally(() => startingRuns.delete(starting));
      startingRuns.set(starting, startingRun);
    }
  }
}

function markInterruptedRuns(dependencies: TaskDependencies): void {
  const { tasks, taskProcesses } = dependencies;
  for (const task of tasks.fetchAll()) {
    if (task.lastRun?.status === 'running' && !taskProcesses.isRunning(task.id)) {
      notifyUserOfRunEnd(dependencies, tasks.update(task.id, { lastRun: { ...task.lastRun, status: 'interrupted' } }));
    }
  }
}

async function stopStartingRuns(dependencies: TaskDependencies, startingRuns: Map<Promise<void>, StartingRun>): Promise<void> {
  if (startingRuns.size === 0) return;
  await waitAtMost(Promise.all(startingRuns.keys()), STOP_GRACE_MS);
  for (const [starting, startingRun] of startingRuns) {
    startingRuns.delete(starting);
    recordRunThatDidNotStart(dependencies, startingRun, new QuitInProgressError());
  }
}

async function waitAtMost(promise: Promise<unknown>, timeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([promise, new Promise((resolve) => (timer = setTimeout(resolve, timeoutMs)))]);
  clearTimeout(timer);
}

function recordRunThatDidNotStart(dependencies: TaskDependencies, { taskId, scheduledFor }: StartingRun, error: unknown): void {
  if (!dependencies.tasks.has(taskId) || dependencies.taskProcesses.isRunning(taskId)) return;
  const finishedAt = new Date().toISOString();
  const endedTask = dependencies.tasks.update(taskId, {
    lastRun:
      error instanceof QuitInProgressError
        ? { status: 'stopped', stopCause: 'quit', scheduledFor, finishedAt }
        : { status: 'failed', scheduledFor, finishedAt },
  });
  notifyTask(dependencies, endedTask);
  notifyUserOfRunEnd(dependencies, endedTask);
}

function notifyTask({ notify }: TaskDependencies, task: ScheduledTask): void {
  notify('taskUpdated', buildTaskView(task, new Date()));
}

function notifyUserOfRunEnd(dependencies: TaskDependencies, task: ScheduledTask): void {
  const draft = buildScheduledRunNotificationDraft(task);
  if (!draft) return;
  if (task.lastRun?.stopCause === 'quit') createNotification(dependencies, draft);
  else notifyUser(dependencies, draft);
}
