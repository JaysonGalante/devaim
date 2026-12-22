import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, onScopeDispose, shallowRef, watch } from 'vue';
import { describeModelWarning, useModelList } from '#renderer/agents/index.ts';
import { PROJECT_GATEWAY, projectsQuery } from '#renderer/projects/index.ts';
import type { Project, TaskView } from '#shared/contract';
import type { Text } from '#shared/i18n/text.ts';
import { type AwaitedRun, type ShownLog, hasAwaitedRunEnded } from '../domain/task-log.ts';
import { SCHEDULING_GATEWAY } from './ports.ts';
import { deleteTask, readTasksAgain, runTask, tasksQuery, updateTask } from './queries.ts';
import { useTaskLog } from './use-task-log.ts';

const CLOCK_TICK_MS = 60 * 1000;

export interface ScheduledTasks {
  // The tasks, live. Undefined until read once.
  readonly tasks: Readonly<Ref<readonly TaskView[] | undefined>>;
  readonly projects: Readonly<Ref<readonly Project[]>>;
  // Why the model of a task cannot run, by the id of the task, live.
  readonly modelWarnings: Readonly<Ref<ReadonlyMap<string, Text>>>;
  // The time that "in 2 hours" and "5 minutes ago" count from: each minute, and each time the tasks are read or change.
  readonly now: Readonly<Ref<number>>;
  // Why the last change failed, until the next one starts, else why the last read failed. failures counts both, so that
  // a screen reader says each one, even in the same words.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  // The tasks that the user asked to run, until the main process started or refused each run.
  readonly startingTaskIds: Readonly<Ref<ReadonlySet<string>>>;
  readonly log: Readonly<Ref<ShownLog | null>>;
  // Runs a task now, whose log opens once the run ends, unless the user opens another log or closes that one meanwhile.
  readonly run: (task: TaskView) => Promise<void>;
  readonly setEnabled: (taskId: string, isEnabled: boolean) => Promise<void>;
  // Deletes a task, once the user confirms it. A second call for a task is ignored while the first one waits.
  readonly remove: (taskId: string) => Promise<void>;
  readonly showLog: (taskId: string) => void;
  readonly closeLog: () => void;
  readonly readAgain: () => void;
}

// The scheduled tasks and the log of the last run of one. The changes are called as they are, with the state of the
// screen kept here: they run side by side, while useMutation() follows its last call only.
export function useScheduledTasks(): ScheduledTasks {
  const gateway = inject(SCHEDULING_GATEWAY);
  const projectGateway = inject(PROJECT_GATEWAY);
  if (!gateway || !projectGateway)
    throw new Error('The scheduling and projects gateways are not provided: createRendererApp() provides them.');
  const queryClient = useQueryClient();
  const data = { queryClient, scheduling: gateway };
  const { data: tasks, dataUpdatedAt, error: readError, errorUpdateCount } = useQuery(tasksQuery(gateway));
  const { data: projects } = useQuery(projectsQuery(projectGateway));
  const modelList = useModelList();
  const {
    log,
    open: openLog,
    close: closeLog,
  } = useTaskLog((taskId) => tasks.value?.find(({ id }) => id === taskId)?.lastRun?.status === 'running');
  const now = shallowRef(Date.now());
  const changeError = shallowRef<unknown>(null);
  const changeFailures = shallowRef(0);
  const startingTaskIds = shallowRef<ReadonlySet<string>>(new Set());
  const deletingTaskIds = new Set<string>();
  let awaitedRun: AwaitedRun | null = null;

  const tick = () => {
    now.value = Date.now();
  };
  const clock = setInterval(tick, CLOCK_TICK_MS);
  onScopeDispose(() => {
    clearInterval(clock);
  });
  watch(dataUpdatedAt, tick, { flush: 'sync' });

  onScopeDispose(
    gateway.onTaskUpdated(({ id, lastRun }) => {
      if (awaitedRun?.taskId !== id || !hasAwaitedRunEnded(awaitedRun, lastRun)) return;
      awaitedRun = null;
      openLog(id);
    }),
  );

  // Tells whether the change worked. The error of the change before goes as this one starts.
  async function change(run: () => Promise<unknown>): Promise<boolean> {
    changeError.value = null;
    try {
      await run();
      return true;
    } catch (error) {
      changeError.value = error;
      changeFailures.value += 1;
      return false;
    }
  }

  function setStarting(taskId: string, isStarting: boolean): void {
    const next = new Set(startingTaskIds.value);
    if (isStarting) next.add(taskId);
    else next.delete(taskId);
    startingTaskIds.value = next;
  }

  return {
    tasks,
    projects: computed(() => projects.value ?? []),
    modelWarnings: computed(
      () =>
        new Map(
          (tasks.value ?? []).flatMap(({ id, model }) => {
            const warning = describeModelWarning(model, modelList.value);
            return warning ? [[id, warning]] : [];
          }),
        ),
    ),
    now,
    error: computed(() => changeError.value ?? readError.value),
    failures: computed(() => changeFailures.value + errorUpdateCount.value),
    startingTaskIds,
    log,
    run: async ({ id, lastRun }) => {
      if (startingTaskIds.value.has(id)) return;
      const awaitedBefore = awaitedRun;
      const awaited = { taskId: id, previousStart: lastRun?.startedAt };
      awaitedRun = awaited;
      setStarting(id, true);
      const hasStarted = await change(() => runTask(data, id));
      // A run that is refused leaves the wait to the one before, unless the user opened or closed a log meanwhile.
      if (!hasStarted && awaitedRun === awaited) awaitedRun = awaitedBefore;
      setStarting(id, false);
    },
    setEnabled: async (taskId, isEnabled) => {
      await change(() => updateTask(data, taskId, { isEnabled }));
    },
    remove: async (taskId) => {
      if (deletingTaskIds.has(taskId)) return;
      deletingTaskIds.add(taskId);
      await change(() => deleteTask(data, taskId));
      deletingTaskIds.delete(taskId);
    },
    showLog: (taskId) => {
      awaitedRun = null;
      openLog(taskId);
    },
    closeLog: () => {
      if (awaitedRun?.taskId === log.value?.taskId) awaitedRun = null;
      closeLog();
    },
    readAgain: () => {
      void readTasksAgain(queryClient);
    },
  };
}
