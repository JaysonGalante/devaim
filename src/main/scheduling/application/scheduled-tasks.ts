import crypto from 'node:crypto';
import { type AgentConfigDependencies, buildSharedConfigContent } from '#main/agents/application/agent-config.ts';
import { fetchModelCatalogForCheck, findTurnedOffSwitchNow } from '#main/agents/application/model-catalog.ts';
import { findModelInfo, isVariantOffered } from '#main/agents/domain/model-catalog.ts';
import type { ModelInfo } from '#shared/contract';
import { type NotificationDependencies, createNotification, notifyUser } from '#main/notifications/application/notify-user.ts';
import { buildScheduledRunNotificationDraft } from '#main/notifications/domain/notification.ts';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import { findProjectRepository } from '#main/settings/domain/repositories.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { Collection } from '#main/shared/infrastructure/json-collection.ts';
import { STOP_GRACE_MS } from '#main/shared/infrastructure/process-groups.ts';
import { waitAtMost } from '#main/shared/infrastructure/wait-at-most.ts';
import type { Notify } from '#main/terminals/application/project-terminals.ts';
import type { ScheduledTask, TaskFields, TaskRun, TaskStopCause, TaskView } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { type TranslatableText, text } from '#shared/i18n/text.ts';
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

export async function deleteTask({ tasks, taskProcesses, confirmation }: TaskDependencies, taskId: string): Promise<boolean> {
  const task = tasks.fetch(taskId);
  const isConfirmed = await confirmation.confirm({
    message: text('scheduling.tasks.deleteConfirm', { name: task.name }),
    details: taskProcesses.isRunning(taskId) ? [text('scheduling.tasks.deleteStopsRun')] : [],
    confirmLabel: text('scheduling.tasks.deleteTask'),
  });
  if (!isConfirmed) return false;
  // Once the task is gone, no run of it can start. The stop goes on alone: a run can take a while to end.
  tasks.remove(taskId);
  void taskProcesses.stop(taskId, 'task-deletion');
  return true;
}

export async function runTask(dependencies: TaskDependencies, taskId: string): Promise<void> {
  const { tasks, projects, taskProcesses, settings } = dependencies;
  if (taskProcesses.isRunning(taskId)) throw new UserFacingError('errors.scheduling.alreadyRunning');
  const task = tasks.fetch(taskId);
  const startedAt = new Date().toISOString();
  const logPath = taskProcesses.buildLogPath(taskId, startedAt);
  const turnedOffSwitch = task.model ? await findTurnedOffSwitchNow(dependencies, task.model) : null;
  if (task.model && turnedOffSwitch) {
    recordRunFailedBeforeStart(dependencies, task.id, {
      reason:
        turnedOffSwitch.kind === 'provider'
          ? text('scheduling.tasks.modelOff', { model: task.model })
          : text('scheduling.tasks.freeModelsOff', { model: task.model }),
      startedAt,
      logPath,
    });
    return;
  }
  const availableModels = task.model
    ? await fetchModelCatalogForCheck(dependencies, (catalog) => Boolean(findModelInfo(catalog, task.model!)))
    : null;
  if (task.model && (!availableModels || !findModelInfo(availableModels, task.model))) {
    recordRunFailedBeforeStart(dependencies, task.id, {
      reason: text('scheduling.tasks.modelUnavailable', { model: task.model }),
      startedAt,
      logPath,
    });
    return;
  }
  const project = task.projectId ? projects.fetch(task.projectId) : null;
  const repoPath = project ? findProjectRepository(settings.fetch(), project).path : settings.fetch().repoPath;
  const { variant, notice } = findRunVariant(availableModels ?? [], task);
  const configContent = await buildSharedConfigContent(dependencies, { model: task.model, variant });
  const cwd = project ? project.worktreePath : repoPath;
  await dependencies.opencode.waitForDatabase();
  // The user can delete the task while the run gets ready.
  if (!tasks.has(taskId)) return;

  taskProcesses.start(
    { taskId, args: buildRunArgs({ ...task, variant }), cwd, configContent, logPath, notice },
    ({ exitCode, errorMessage, stopCause }) => {
      const status = stopCause ? 'stopped' : errorMessage || exitCode !== 0 ? 'failed' : 'succeeded';
      recordRunEnd(dependencies, taskId, {
        status,
        ...(stopCause && { stopCause }),
        startedAt,
        finishedAt: new Date().toISOString(),
        exitCode,
        logPath,
      });
    },
  );
  notifyTask(dependencies, tasks.update(taskId, { lastRun: { status: 'running', startedAt, logPath } }));
}

export function readTaskLog({ tasks, taskProcesses }: TaskDependencies, taskId: string): string | null {
  const logPath = tasks.fetch(taskId).lastRun?.logPath;
  return logPath ? taskProcesses.readLogTail(logPath) : null;
}

export function startTaskScheduler(dependencies: TaskDependencies): TaskScheduler {
  attempt('mark the runs that devaim interrupted', () => markInterruptedRuns(dependencies));
  const startingRuns = new Map<Promise<void>, StartingRun>();
  const check = () => attempt('run the tasks that are due', () => runDueTasks(dependencies, startingRuns));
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

export async function stopRunningTasksForProject(
  { tasks, taskProcesses }: { tasks: Pick<TaskRepository, 'fetchAll'>; taskProcesses: Pick<TaskProcessRunner, 'isRunning' | 'stop'> },
  projectId: string,
): Promise<string[]> {
  const runningIds = tasks
    .fetchAll()
    .filter((task) => task.projectId === projectId && taskProcesses.isRunning(task.id))
    .map((task) => task.id);
  await Promise.all(runningIds.map((taskId) => taskProcesses.stop(taskId, 'project-move')));
  return runningIds;
}

function findRunVariant(
  models: ModelInfo[],
  { model, variant }: ScheduledTask,
): { variant: string | null; notice: TranslatableText | null } {
  if (!model || !variant) return { variant, notice: null };
  if (isVariantOffered(models, model, variant)) return { variant, notice: null };
  return {
    variant: null,
    notice: text('scheduling.tasks.effortDropped', { variant, model }),
  };
}

function recordRunFailedBeforeStart(
  dependencies: TaskDependencies,
  taskId: string,
  { reason, startedAt, logPath }: { reason: TranslatableText; startedAt: string; logPath: string },
): void {
  dependencies.taskProcesses.writeLog(logPath, reason);
  recordRunEnd(dependencies, taskId, { status: 'failed', startedAt, finishedAt: new Date().toISOString(), exitCode: null, logPath });
}

// Records nothing for a task that the user deleted during its run.
function recordRunEnd(dependencies: TaskDependencies, taskId: string, lastRun: TaskRun): void {
  if (!dependencies.tasks.has(taskId)) return;
  const endedTask = dependencies.tasks.update(taskId, { lastRun });
  notifyTask(dependencies, endedTask);
  notifyUserOfRunEnd(dependencies, endedTask);
}

// The file of the tasks can be damaged. Their screen says why, and devaim looks at the file again at the next check.
function attempt(step: string, run: () => void): void {
  try {
    run();
  } catch (error) {
    console.warn(`Could not ${step}:`, error);
  }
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

function recordRunThatDidNotStart(dependencies: TaskDependencies, { taskId, scheduledFor }: StartingRun, error: unknown): void {
  if (dependencies.taskProcesses.isRunning(taskId)) return;
  const finishedAt = new Date().toISOString();
  recordRunEnd(
    dependencies,
    taskId,
    error instanceof QuitInProgressError
      ? { status: 'stopped', stopCause: 'quit', scheduledFor, finishedAt }
      : { status: 'failed', scheduledFor, finishedAt },
  );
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
