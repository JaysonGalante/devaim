import crypto from 'node:crypto';
import type { ScheduledTask, TaskFields, TaskView } from '../../../shared/contract/scheduling.ts';
import { UserFacingError, text } from '../../../shared/errors.ts';
import { type AgentConfigDependencies, buildSharedConfigContent } from '../../agents/application/agent-config.ts';
import type { ProjectRepository } from '../../projects/application/ports.ts';
import type { Collection } from '../../shared/infrastructure/json-collection.ts';
import type { Confirmation } from '../../shared/infrastructure/confirmation-dialog.ts';
import type { Notify } from '../../terminals/application/project-terminals.ts';
import { assertTaskFields, buildRunArgs, buildScheduledTask, buildTaskView, findDueRun, isRescheduled } from '../domain/scheduled-task.ts';
import { type NotificationDependencies, notifyUser } from '../../notifications/application/notify-user.ts';
import { buildScheduledRunNotificationDraft } from '../../notifications/domain/notification.ts';

const CHECK_INTERVAL_MS = 30 * 1000;

export type TaskRepository = Collection<ScheduledTask>;

export interface TaskProcessRunner {
  isRunning(taskId: string): boolean;
  start(
    request: { taskId: string; args: string[]; cwd: string; configContent: string; logPath: string },
    onFinish: (exitCode: number | null, errorMessage?: string) => void,
  ): void;
  buildLogPath(taskId: string, startedAt: string): string;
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
  const configContent = await buildSharedConfigContent(dependencies);
  const cwd = task.projectId ? projects.fetch(task.projectId).worktreePath : settings.fetch().repoPath;

  taskProcesses.start({ taskId, args: buildRunArgs(task), cwd, configContent, logPath }, (exitCode, errorMessage) => {
    const status = errorMessage || exitCode !== 0 ? 'failed' : 'succeeded';
    const finishedTask = tasks.update(taskId, { lastRun: { status, startedAt, finishedAt: new Date().toISOString(), exitCode, logPath } });
    notifyTask(dependencies, finishedTask);
    notifyUserOfRunEnd(dependencies, finishedTask);
  });
  notifyTask(dependencies, tasks.update(taskId, { lastRun: { status: 'running', startedAt, logPath } }));
}

export function readTaskLog({ tasks, taskProcesses }: TaskDependencies, taskId: string): string | null {
  const logPath = tasks.fetch(taskId).lastRun?.logPath;
  return logPath ? taskProcesses.readLogTail(logPath) : null;
}

export function startTaskScheduler(dependencies: TaskDependencies): NodeJS.Timeout {
  markInterruptedRuns(dependencies);
  const check = () => runDueTasks(dependencies);
  check();
  return setInterval(check, CHECK_INTERVAL_MS);
}

function runDueTasks(dependencies: TaskDependencies): void {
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
      runTask(dependencies, task.id).catch(() => recordRunThatDidNotStart(dependencies, task.id, scheduledFor));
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

function recordRunThatDidNotStart(dependencies: TaskDependencies, taskId: string, scheduledFor: string): void {
  if (!dependencies.tasks.has(taskId) || dependencies.taskProcesses.isRunning(taskId)) return;
  const failedTask = dependencies.tasks.update(taskId, {
    lastRun: { status: 'failed', scheduledFor, finishedAt: new Date().toISOString() },
  });
  notifyTask(dependencies, failedTask);
  notifyUserOfRunEnd(dependencies, failedTask);
}

function notifyTask({ notify }: TaskDependencies, task: ScheduledTask): void {
  notify('taskUpdated', buildTaskView(task, new Date()));
}

function notifyUserOfRunEnd(dependencies: TaskDependencies, task: ScheduledTask): void {
  const draft = buildScheduledRunNotificationDraft(task);
  if (draft) notifyUser(dependencies, draft);
}
