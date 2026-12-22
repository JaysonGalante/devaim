import { QueryClient, type QueryKey, useQuery } from '@tanstack/vue-query';
import { describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { modelsQuery, reviewsQuery, sessionHistoryQuery } from '#renderer/agents/index.ts';
import { projectsQuery } from '#renderer/projects/index.ts';
import { INVOKE_METHODS, type InvokeApi, type ModelList, type SessionSummary, type TaskView } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { type FakeDevaim, createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelList } from '#test-support/generators/model-list.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { recordMarksOutside } from '#test-support/marks.ts';
import {
  type SchedulingData,
  connectScheduling,
  createTask,
  deleteTask,
  readTaskLog,
  readTasks,
  runTask,
  taskLogQuery,
  tasksQuery,
  updateTask,
} from './queries.ts';

type Gateway = SchedulingData['scheduling'];

function generateTaskView(overrides: Partial<TaskView> = {}): TaskView {
  return { ...generateScheduledTask(), nextRunAt: '2026-12-21T12:00:00.000Z', ...overrides };
}

const taskOne = generateTaskView({ id: 'task-1' });
const taskTwo = generateTaskView({ id: 'task-2' });
const fields = { ...taskOne, name: 'Monday release' };

function setUpScheduling(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim(calls);
  const queryClient = new QueryClient();
  const data: SchedulingData = { queryClient, scheduling: devaim };
  return { devaim, queryClient, data };
}

// Fills every key of the scheduling, the tasks unless told otherwise, and keys of other contexts, so a test sees which
// ones a change writes and which it marks stale, and records any mark on a key it did not seed.
function seedEveryKey(queryClient: QueryClient, devaim: FakeDevaim, { areTasksRead = true } = {}) {
  const keys: Record<string, QueryKey> = {
    ...(areTasksRead && { tasks: tasksQuery(devaim).queryKey }),
    logOne: taskLogQuery(devaim, 'task-1').queryKey,
    logTwo: taskLogQuery(devaim, 'task-2').queryKey,
    models: modelsQuery(devaim).queryKey,
    sessions: sessionHistoryQuery(devaim).queryKey,
    reviews: reviewsQuery(devaim, 'project-1').queryKey,
    projects: projectsQuery(devaim).queryKey,
  };
  const seeded: Record<string, unknown> = {
    ...Object.fromEntries(Object.keys(keys).map((name) => [name, { seeded: name }])),
    tasks: [taskOne, taskTwo],
  };
  for (const [name, key] of Object.entries(keys)) queryClient.setQueryData(key, seeded[name]);
  return {
    listStale: () =>
      Object.entries(keys)
        .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
        .map(([name]) => name)
        .sort(),
    listWritten: () =>
      Object.entries(keys)
        .map(([name, key]) => [name, queryClient.getQueryData(key)])
        .filter(([name, cached]) => JSON.stringify(cached) !== JSON.stringify(seeded[name as string])),
    listMarksOutside: recordMarksOutside(queryClient),
  };
}

function listCalledMethods(devaim: FakeDevaim): string[] {
  return INVOKE_METHODS.filter((method) => devaim[method].mock.calls.length > 0);
}

// A read that answers after a timer: only a change that waits for the screen to read again sees its answer.
function answerLater(answer: unknown) {
  return () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(answer);
      }, 20);
    });
}

const READS = [
  {
    read: 'tasksQuery',
    method: 'listTasks',
    options: (scheduling: Gateway) => tasksQuery(scheduling),
    run: (data: SchedulingData) => readTasks(data),
    args: [],
  },
  {
    read: 'taskLogQuery',
    method: 'readTaskLog',
    options: (scheduling: Gateway) => taskLogQuery(scheduling, 'task-1'),
    run: (data: SchedulingData) => readTaskLog(data, 'task-1'),
    args: ['task-1'],
  },
] as const;

describe('the scheduled tasks', () => {
  it.each(READS)('$read reads through $method, with its arguments, each time it is asked for', async ({ method, options, args }) => {
    const answer = vi.fn().mockResolvedValueOnce({ answer: 'first' }).mockResolvedValueOnce({ answer: 'second' });
    const { devaim, queryClient } = setUpScheduling({ [method]: answer });

    const read = [await queryClient.query(options(devaim) as never), await queryClient.query(options(devaim) as never)];

    expect(read).toEqual([{ answer: 'first' }, { answer: 'second' }]);
    expect(answer.mock.calls).toEqual([args, args]);
  });

  it.each(READS)(
    'is read by the old window for each call, even while an earlier one is still running, and written: $read',
    async ({ method, options, run, args }) => {
      const answer = vi.fn().mockResolvedValueOnce({ answer: 'first' }).mockResolvedValueOnce({ answer: 'second' });
      const { devaim, queryClient, data } = setUpScheduling({ [method]: answer });

      const read = await Promise.all([run(data), run(data)]);

      expect(read).toEqual([{ answer: 'first' }, { answer: 'second' }]);
      expect(answer.mock.calls).toEqual([args, args]);
      expect(queryClient.getQueryData(options(devaim).queryKey as QueryKey)).toEqual({ answer: 'second' });
    },
  );

  it('keeps apart the log of each task, read by a screen or by the old window', async () => {
    const { devaim, queryClient, data } = setUpScheduling({ readTaskLog: (taskId) => Promise.resolve(`log of ${taskId}`) });

    const queried = await Promise.all([
      queryClient.query(taskLogQuery(devaim, 'task-1')),
      queryClient.query(taskLogQuery(devaim, 'task-2')),
    ]);
    await Promise.all([readTaskLog(data, 'task-3'), readTaskLog(data, 'task-4')]);

    expect([
      ...queried,
      queryClient.getQueryData(taskLogQuery(devaim, 'task-3').queryKey),
      queryClient.getQueryData(taskLogQuery(devaim, 'task-4').queryKey),
    ]).toEqual(['log of task-1', 'log of task-2', 'log of task-3', 'log of task-4']);
  });
});

const updatedOne = { ...taskOne, name: 'Renamed', nextRunAt: '2026-12-28T12:00:00.000Z' };
const newTask = generateTaskView({ id: 'task-3' });
const create = (data: SchedulingData) => createTask(data, fields);
const update = (data: SchedulingData) => updateTask(data, 'task-1', { name: 'Renamed' });
const remove = (data: SchedulingData) => deleteTask(data, 'task-1');
const run = (data: SchedulingData) => runTask(data, 'task-1');

const CHANGES = [
  { change: 'createTask', run: create, args: [fields], answer: newTask, written: [['tasks', [taskOne, taskTwo, newTask]]], stale: [] },
  {
    change: 'updateTask',
    run: update,
    args: ['task-1', { name: 'Renamed' }],
    answer: updatedOne,
    written: [['tasks', [updatedOne, taskTwo]]],
    stale: [],
  },
  { change: 'deleteTask', run: remove, args: ['task-1'], answer: true, written: [['logOne', undefined]], stale: ['tasks'] },
  { change: 'deleteTask', run: remove, args: ['task-1'], answer: false, written: [], stale: [] },
  { change: 'runTask', run, args: ['task-1'], answer: undefined, written: [], stale: ['logOne', 'models', 'sessions'] },
] as const;

// What a change that fails marks stale: all it would have written or marked, whatever the main process answered.
const FAILING_CHANGES = [
  { change: 'createTask', run: create, stale: ['tasks'] },
  { change: 'updateTask', run: update, stale: ['tasks'] },
  { change: 'deleteTask', run: remove, stale: ['logOne', 'tasks'] },
  { change: 'runTask', run, stale: ['logOne', 'models', 'sessions'] },
] as const;

// The read behind each key a change marks stale, and the queries a screen showing it holds.
const SCREENS = {
  tasks: { method: 'listTasks', options: (devaim: FakeDevaim) => tasksQuery(devaim) },
  logOne: { method: 'readTaskLog', options: (devaim: FakeDevaim) => taskLogQuery(devaim, 'task-1') },
  models: { method: 'listModels', options: (devaim: FakeDevaim) => modelsQuery(devaim) },
  sessions: { method: 'listSessionHistory', options: (devaim: FakeDevaim) => sessionHistoryQuery(devaim) },
} as const;
// Only the History reads the history, each time it is shown: a change marks it stale without reading it. A change does
// not wait for the models.
const isReadAgain = (name: keyof typeof SCREENS) => name !== 'sessions' && name !== 'models';

describe('the changes of the scheduled tasks', () => {
  it.each(CHANGES)(
    '$change, answered $answer, writes the task it returns and marks stale what else it changes, with no other call',
    async ({ change, run, args, answer, written, stale }) => {
      const { devaim, queryClient, data } = setUpScheduling({ [change]: () => Promise.resolve(answer) });
      const keys = seedEveryKey(queryClient, devaim);

      const returned = await run(data);

      expect(returned).toEqual(answer);
      expect(devaim[change]).toHaveBeenCalledWith(...args);
      expect(keys.listWritten()).toEqual(written);
      expect(keys.listStale()).toEqual(stale);
      expect(keys.listMarksOutside()).toEqual([]);
      expect(listCalledMethods(devaim)).toEqual([change]);
    },
  );

  it.each(FAILING_CHANGES)(
    '$change marks stale all it would have written or marked when it fails, and fails the same way',
    async ({ change, run, stale }) => {
      const { devaim, queryClient, data } = setUpScheduling({ [change]: () => Promise.reject(new Error('Task refused')) });
      const keys = seedEveryKey(queryClient, devaim);

      await expect(run(data)).rejects.toThrow('Task refused');

      expect(keys.listWritten()).toEqual([]);
      expect(keys.listStale()).toEqual(stale);
      expect(keys.listMarksOutside()).toEqual([]);
    },
  );

  it.each([
    { change: 'createTask', run: create, answer: newTask },
    { change: 'updateTask', run: update, answer: updatedOne },
  ] as const)('$change writes nothing into tasks no screen read yet', async ({ change, run, answer }) => {
    const { devaim, queryClient, data } = setUpScheduling({ [change]: () => Promise.resolve(answer) });

    await run(data);

    expect(queryClient.getQueryData(tasksQuery(devaim).queryKey)).toBeUndefined();
  });

  // A screen shows each key the change marks stale; one of them answers its second read late, so that the change, to
  // end with every screen read again, has to wait for the mark of that key.
  it.each([
    ...CHANGES.filter(({ stale }) => stale.length > 0).flatMap(({ change, run, answer, stale }) =>
      stale
        .filter(isReadAgain)
        .map((late) => ({ change, run, call: () => Promise.resolve(answer), ends: 'ends', shown: stale.filter(isReadAgain), late })),
    ),
    ...FAILING_CHANGES.flatMap(({ change, run, stale }) =>
      stale.filter(isReadAgain).map((late) => ({
        change,
        run,
        call: () => Promise.reject(new Error('Task refused')),
        ends: 'fails',
        shown: stale.filter(isReadAgain),
        late,
      })),
    ),
  ])(
    '$change has the screens showing what it marks stale read it again before it $ends, $late answering late',
    async ({ change, run, call, shown, late }) => {
      const reads = Object.fromEntries(
        shown.map((name) => [
          SCREENS[name].method,
          vi
            .fn()
            .mockResolvedValueOnce('first')
            .mockImplementationOnce(name === late ? answerLater('second') : () => Promise.resolve('second')),
        ]),
      );
      const { devaim, queryClient, data } = setUpScheduling({ ...reads, [change]: call });
      const screen = effectScope();
      const screens = screen.run(() => shown.map((name) => useQuery(SCREENS[name].options(devaim) as never, queryClient)));
      try {
        await vi.waitUntil(() => screens?.every((query) => query.isSuccess.value));

        await run(data).catch(() => null);

        expect(Object.values(reads).map((read) => read.mock.calls.length)).toEqual(shown.map(() => 2));
        expect(screens?.map((query) => query.data.value)).toEqual(shown.map(() => 'second'));
      } finally {
        screen.stop();
      }
    },
  );
});

describe('the models and the history of the sessions, which a run marks stale', () => {
  it.each([
    { ends: 'ends', call: () => Promise.resolve(undefined) },
    { ends: 'fails', call: () => Promise.reject(new Error('Task refused')) },
  ])('runTask has a screen showing the models read them again, without waiting for them, when it $ends', async ({ call }) => {
    const { call: listModels, answers } = answerWhenTold<[boolean], ModelList>();
    const { devaim, queryClient, data } = setUpScheduling({ runTask: call, listModels });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(modelsQuery(devaim), queryClient));
    try {
      answers[0]?.resolve(generateModelList());
      await vi.waitUntil(() => shown?.isSuccess.value);

      await run(data).catch(() => null);

      expect({ reads: listModels.mock.calls.length, isReading: shown?.isFetching.value }).toEqual({ reads: 2, isReading: true });
    } finally {
      screen.stop();
    }
  });

  it.each([
    { ends: 'ends', call: () => Promise.resolve(undefined) },
    { ends: 'fails', call: () => Promise.reject(new Error('Task refused')) },
  ])('runTask leaves a screen showing the history stale, unread, when it $ends', async ({ call }) => {
    const { call: listSessionHistory, answers } = answerWhenTold<[], SessionSummary[]>();
    const { devaim, queryClient, data } = setUpScheduling({ runTask: call, listSessionHistory });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(sessionHistoryQuery(devaim), queryClient));
    try {
      answers[0]?.resolve([]);
      await vi.waitUntil(() => shown?.isSuccess.value);

      await run(data).catch(() => null);

      expect({ reads: listSessionHistory.mock.calls.length, isStale: shown?.isStale.value }).toEqual({ reads: 1, isStale: true });
    } finally {
      screen.stop();
    }
  });
});

describe('the scheduled tasks that taskUpdated brings', () => {
  function setUpWatcher({ areTasksRead = true } = {}) {
    const { devaim, queryClient } = setUpScheduling();
    const keys = seedEveryKey(queryClient, devaim, { areTasksRead });
    const disconnect = connectScheduling({ queryClient, scheduling: devaim });
    return { devaim, queryClient, keys, disconnect };
  }

  const startedAt = '2026-12-18T10:00:00.000Z';
  const running = { ...taskOne, lastRun: { status: 'running' as const, startedAt } };
  const ended = { ...taskOne, lastRun: { status: 'succeeded' as const, startedAt, finishedAt: '2026-12-18T10:05:00.000Z', exitCode: 0 } };
  const missed = { ...taskOne, lastRun: { status: 'missed' as const, scheduledFor: '2026-12-14T12:00:00.000Z' } };
  // A run that fails before it starts, as when the model of the task is turned off, at the time it was asked for.
  const failedBeforeStart = (at: string) => ({
    ...taskOne,
    lastRun: { status: 'failed' as const, startedAt: at, finishedAt: at, exitCode: null },
  });
  const RUN_DATA = ['logOne', 'models', 'sessions'];

  it.each([
    { change: 'a run that starts', task: running, tasks: [running, taskTwo], stale: RUN_DATA },
    { change: 'a run that ends', before: running, task: ended, tasks: [ended, taskTwo], stale: ['logOne', 'sessions'] },
    {
      change: 'a run that fails before it starts',
      task: failedBeforeStart(startedAt),
      tasks: [failedBeforeStart(startedAt), taskTwo],
      stale: ['logOne', 'models'],
    },
    {
      change: 'a run that fails before it starts, after another one did',
      before: failedBeforeStart('2026-12-18T09:00:00.000Z'),
      task: failedBeforeStart(startedAt),
      tasks: [failedBeforeStart(startedAt), taskTwo],
      stale: ['logOne', 'models'],
    },
    { change: 'a missed run', task: missed, tasks: [missed, taskTwo], stale: ['logOne'] },
    {
      change: 'a run scheduled, or an effort dropped',
      before: ended,
      task: { ...ended, variant: null, lastScheduledFor: startedAt },
      tasks: [{ ...ended, variant: null, lastScheduledFor: startedAt }, taskTwo],
      stale: [],
    },
    { change: 'a task not listed yet, that never ran', task: newTask, tasks: [taskOne, taskTwo, newTask], stale: [] },
  ])(
    'writes the task into the tasks, and marks stale what its last run changes, with no call: $change',
    ({ before, task, tasks, stale }) => {
      const { devaim, queryClient, keys, disconnect } = setUpWatcher();
      if (before) queryClient.setQueryData(tasksQuery(devaim).queryKey, [before, taskTwo]);

      devaim.emit('taskUpdated', task);
      disconnect();

      expect(queryClient.getQueryData(tasksQuery(devaim).queryKey)).toEqual(tasks);
      expect(keys.listStale()).toEqual(stale);
      expect(keys.listMarksOutside()).toEqual([]);
      expect(listCalledMethods(devaim)).toEqual([]);
    },
  );

  it.each([
    { change: 'a run', task: ended, stale: RUN_DATA },
    { change: 'a missed run', task: missed, stale: ['logOne'] },
    { change: 'a task that never ran', task: taskOne, stale: [] },
  ])('marks stale what the last run may have changed when no screen read the tasks, and writes no tasks: $change', ({ task, stale }) => {
    const { devaim, queryClient, keys, disconnect } = setUpWatcher({ areTasksRead: false });

    devaim.emit('taskUpdated', task);
    disconnect();

    expect(queryClient.getQueryData(tasksQuery(devaim).queryKey)).toBeUndefined();
    expect(keys.listStale()).toEqual(stale);
    expect(keys.listMarksOutside()).toEqual([]);
  });

  // Only the History reads the history, each time it is shown: a run that starts or ends while it stays mounted,
  // hidden, reads nothing.
  it.each([
    { change: 'a run that starts', task: running },
    { change: 'a run that ends', before: running, task: ended },
  ])('leaves a screen showing the history stale, unread: $change', async ({ before, task }) => {
    const { call: listSessionHistory, answers } = answerWhenTold<[], SessionSummary[]>();
    const { devaim, queryClient } = setUpScheduling({ listSessionHistory });
    queryClient.setQueryData(tasksQuery(devaim).queryKey, [before ?? taskOne, taskTwo]);
    const disconnect = connectScheduling({ queryClient, scheduling: devaim });
    const screen = effectScope();
    const shown = screen.run(() => useQuery(sessionHistoryQuery(devaim), queryClient));
    try {
      answers[0]?.resolve([]);
      await vi.waitUntil(() => shown?.isSuccess.value);

      devaim.emit('taskUpdated', task);
      await vi.waitUntil(() => shown?.isStale.value);

      expect(listSessionHistory).toHaveBeenCalledTimes(1);
    } finally {
      disconnect();
      screen.stop();
    }
  });

  it('writes and marks nothing once it is disconnected', () => {
    const { devaim, keys, disconnect } = setUpWatcher();

    disconnect();
    devaim.emit('taskUpdated', running);

    expect(keys.listWritten()).toEqual([]);
    expect(keys.listStale()).toEqual([]);
    expect(devaim.countListeners('taskUpdated')).toBe(0);
  });
});
