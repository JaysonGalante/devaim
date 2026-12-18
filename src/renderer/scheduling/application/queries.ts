import { type QueryClient, queryOptions } from '@tanstack/vue-query';
import { markModelsStale, markSessionHistoryStale } from '#renderer/agents/index.ts';
import { isSame, markStale, runChange, write } from '#renderer/shared/cache/index.ts';
import type { TaskFields, TaskView } from '#shared/contract';
import type { SchedulingGateway } from './ports.ts';

export interface SchedulingData {
  queryClient: QueryClient;
  scheduling: SchedulingGateway;
}

const TASKS_KEY = ['scheduling', 'tasks'] as const;
const LOG_KEY = ['scheduling', 'log'] as const;

function buildLogKey(taskId: string) {
  return [...LOG_KEY, taskId] as const;
}

// Each is read again each time it is asked for.

// The main process tells the next run of each task from the moment it lists them.
export function tasksQuery(scheduling: SchedulingGateway) {
  return queryOptions({ queryKey: TASKS_KEY, queryFn: () => scheduling.listTasks() });
}

// The end of the log of the last run of a task, null when it never ran: the log grows while the task runs.
export function taskLogQuery(scheduling: SchedulingGateway, taskId: string) {
  return queryOptions({ queryKey: buildLogKey(taskId), queryFn: () => scheduling.readTaskLog(taskId) });
}

// The old window reads at the moments it always has: each call reaches the main process, even while an earlier read
// of the same data is still running, and writes what it reads.

export async function readTasks({ queryClient, scheduling }: SchedulingData): Promise<TaskView[]> {
  return write(queryClient, tasksQuery(scheduling).queryKey, await scheduling.listTasks());
}

export async function readTaskLog({ queryClient, scheduling }: SchedulingData, taskId: string): Promise<string | null> {
  return write(queryClient, taskLogQuery(scheduling, taskId).queryKey, await scheduling.readTaskLog(taskId));
}

// Writes each task that taskUpdated carries, until the returned function is called. The main process sends it for each
// run, whether the window or the schedule started it, and also when it schedules a run or drops the effort of a task
// whose model no longer offers it. So the last run of the task tells what changed, compared with the tasks read:
// - a run that starts marks stale the log of the task, the history, which lists the OpenCode session of each run, and
//   the models, which the main process lists again before a run when the model of the task is missing;
// - a run that ends after it started marks the log and the history;
// - a run that fails before it starts, which starts no session, marks the log and the models;
// - a missed run, which never started, marks the log, which it leaves empty;
// - a last run unchanged marks nothing.
// When the tasks were not read, the window cannot tell how a run went: a run marks the log, the history and the models.
export function connectScheduling({ queryClient, scheduling }: SchedulingData): () => void {
  return scheduling.onTaskUpdated((task) => {
    const before = queryClient.getQueryData<TaskView[]>(TASKS_KEY)?.find((candidate) => candidate.id === task.id);
    writeTask(queryClient, task);
    const { lastRun } = task;
    if (!lastRun || (before && isSame(before.lastRun, lastRun))) return;
    void markStale(queryClient, [buildLogKey(task.id)]);
    if (lastRun.status === 'missed') return;
    const hasEnded = before?.lastRun?.status === 'running';
    if (!before || hasEnded || lastRun.status === 'running') void markSessionHistoryStale(queryClient);
    if (!hasEnded) void markModelsStale(queryClient);
  });
}

// Creating or changing a task writes the task the main process returns into the tasks. Deleting one marks the tasks
// stale and forgets its log, which the main process can no longer read: a screen showing it keeps the last log it read,
// and hides it once the task leaves the tasks. A deletion the user does not confirm answers false and leaves the cache
// as it was. Running one marks stale what a run changes. A change that fails marks stale all it would have written or
// marked.

export async function createTask({ queryClient, scheduling }: SchedulingData, fields: TaskFields): Promise<TaskView> {
  const task = await runChange(
    () => scheduling.createTask(fields),
    () => markStale(queryClient, [TASKS_KEY]),
  );
  return writeTask(queryClient, task);
}

export async function updateTask(
  { queryClient, scheduling }: SchedulingData,
  taskId: string,
  changes: Partial<TaskFields>,
): Promise<TaskView> {
  const task = await runChange(
    () => scheduling.updateTask(taskId, changes),
    () => markStale(queryClient, [TASKS_KEY]),
  );
  return writeTask(queryClient, task);
}

export async function deleteTask({ queryClient, scheduling }: SchedulingData, taskId: string): Promise<boolean> {
  const isDeleted = await runChange(
    () => scheduling.deleteTask(taskId),
    () => markStale(queryClient, [TASKS_KEY, buildLogKey(taskId)]),
  );
  if (!isDeleted) return isDeleted;
  queryClient.removeQueries({ queryKey: buildLogKey(taskId), exact: true });
  await markStale(queryClient, [TASKS_KEY]);
  return isDeleted;
}

// The run itself reaches the window through taskUpdated. Running a task answers nothing: the window cannot tell whether
// the main process listed the models again or started the session, so it always marks them stale with the log, and
// also when the run fails to start, as the main process may fail after.
export async function runTask({ queryClient, scheduling }: SchedulingData, taskId: string): Promise<void> {
  const markRun = () => markRunStale(queryClient, taskId);
  await runChange(() => scheduling.runTask(taskId), markRun);
  await markRun();
}

// Writes a task into the tasks, when they were read: a task they do not hold yet comes last, as the main process lists it.
function writeTask(queryClient: QueryClient, task: TaskView): TaskView {
  queryClient.setQueryData<TaskView[]>(
    TASKS_KEY,
    (tasks) =>
      tasks &&
      (tasks.some((candidate) => candidate.id === task.id)
        ? tasks.map((candidate) => (candidate.id === task.id ? task : candidate))
        : [...tasks, task]),
  );
  return task;
}

async function markRunStale(queryClient: QueryClient, taskId: string): Promise<void> {
  await Promise.all([markStale(queryClient, [buildLogKey(taskId)]), markSessionHistoryStale(queryClient), markModelsStale(queryClient)]);
}
