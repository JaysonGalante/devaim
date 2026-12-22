import { useQuery } from '@tanstack/vue-query';
import { type Ref, computed, inject, shallowRef, watch } from 'vue';
import { type ShownLog, cleanLog, extendLog } from '../domain/task-log.ts';
import { SCHEDULING_GATEWAY } from './ports.ts';
import { taskLogQuery } from './queries.ts';

// How often the log of a task is read again while the task runs, as nothing tells what a run writes.
const FOLLOW_INTERVAL_MS = 1000;

export interface TaskLog {
  // The log shown, live: a run that starts or ends has it read again, and so does each second of the run. Null while
  // none is open.
  readonly log: Readonly<Ref<ShownLog | null>>;
  // Opens the log of a task, or reads it again when it is open.
  readonly open: (taskId: string) => void;
  readonly close: () => void;
}

// The log of the last run of a task, once it is read: while another one is read, the one before stays. isRunning tells
// whether a task runs.
export function useTaskLog(isRunning: (taskId: string) => boolean): TaskLog {
  const gateway = inject(SCHEDULING_GATEWAY);
  if (!gateway) throw new Error('The scheduling gateway is not provided: createRendererApp() provides it.');
  const openTaskId = shallowRef<string | null>(null);
  const { data, error, isFetching, refetch } = useQuery(
    computed(() => {
      const taskId = openTaskId.value;
      return {
        ...taskLogQuery(gateway, taskId ?? ''),
        enabled: taskId !== null,
        refetchInterval: taskId !== null && isRunning(taskId) ? FOLLOW_INTERVAL_MS : (false as const),
      };
    }),
  );
  const log = shallowRef<ShownLog | null>(null);
  watch([data, error, isFetching], () => {
    const taskId = openTaskId.value;
    const hasRead = !isFetching.value && (data.value !== undefined || error.value !== null);
    if (taskId === null || !hasRead) return;
    const content = data.value ?? null;
    const parts = content === null ? null : extendLog(log.value?.parts ?? null, cleanLog(content));
    log.value = { taskId, parts, error: error.value };
  });

  return {
    log,
    open: (taskId) => {
      if (openTaskId.value === taskId) void refetch();
      else openTaskId.value = taskId;
    },
    close: () => {
      openTaskId.value = null;
      log.value = null;
    },
  };
}
