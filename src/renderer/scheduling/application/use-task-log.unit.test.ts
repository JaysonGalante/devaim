import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import type { TaskView } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateTaskView } from '#test-support/generators/scheduled-task.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { tasksQuery } from './queries.ts';
import { useTaskLog } from './use-task-log.ts';

afterEach(() => {
  vi.useRealTimers();
});

// The log of a screen, and the reads of the main process, which answer when the test says so.
async function setUpLog(isRunning: (taskId: string) => boolean = () => false) {
  const { call, answers } = answerWhenTold<[string], string | null>();
  const devaim = createFakeDevaim({ readTaskLog: call });
  const app = createScreenApp({ devaim });
  const taskLog = await app.mountComposable(() => useTaskLog(isRunning));
  const waitForReads = (count: number) =>
    vi.waitFor(() => {
      expect(answers).toHaveLength(count);
    });
  const settle = async () => {
    await vi.waitFor(() => {
      expect(app.data.queryClient.isFetching()).toBe(0);
    });
    await nextTick();
  };
  return { app, devaim, taskLog, answers, waitForReads, settle, listReads: () => call.mock.calls.map(([taskId]) => taskId) };
}

describe('useTaskLog', () => {
  it('reads no log until one is open, and shows it once it is read, without the styles meant for a terminal', async () => {
    const { taskLog, answers, waitForReads, settle, listReads } = await setUpLog();
    const readsBefore = listReads();

    taskLog.open('task-1');
    await waitForReads(1);
    const whileReading = taskLog.log.value;
    answers[0]?.resolve('\u001b[32mDone\u001b[0m');
    await settle();

    expect({ readsBefore, whileReading, log: taskLog.log.value, reads: listReads() }).toEqual({
      readsBefore: [],
      whileReading: null,
      log: { taskId: 'task-1', parts: ['Done'], error: null },
      reads: ['task-1'],
    });
  });

  it.each([
    { read: 'no log', answer: null, parts: null },
    { read: 'an empty log', answer: '', parts: [''] },
  ])('tells $read apart', async ({ answer, parts }) => {
    const { taskLog, answers, waitForReads, settle } = await setUpLog();

    taskLog.open('task-1');
    await waitForReads(1);
    answers[0]?.resolve(answer);
    await settle();

    expect(taskLog.log.value).toEqual({ taskId: 'task-1', parts, error: null });
  });

  it('keeps the log shown while the one of another task is read', async () => {
    const { taskLog, answers, waitForReads, settle } = await setUpLog();
    taskLog.open('task-1');
    await waitForReads(1);
    answers[0]?.resolve('First');
    await settle();

    taskLog.open('task-2');
    await waitForReads(2);
    const whileReading = taskLog.log.value;
    answers[1]?.resolve('Second');
    await settle();

    expect({ whileReading, log: taskLog.log.value }).toEqual({
      whileReading: { taskId: 'task-1', parts: ['First'], error: null },
      log: { taskId: 'task-2', parts: ['Second'], error: null },
    });
  });

  it('closes the log, and opens it again only once it is read again', async () => {
    const { taskLog, answers, waitForReads, settle } = await setUpLog();
    taskLog.open('task-1');
    await waitForReads(1);
    answers[0]?.resolve('Yesterday');
    await settle();

    taskLog.close();
    const closed = taskLog.log.value;
    await nextTick();
    taskLog.open('task-1');
    await waitForReads(2);
    const whileReading = taskLog.log.value;
    answers[1]?.resolve('Today');
    await settle();

    expect({ closed, whileReading, parts: taskLog.log.value?.parts }).toEqual({ closed: null, whileReading: null, parts: ['Today'] });
  });

  it('reads the log again when the user opens the one that is open, as it grows while the task runs', async () => {
    const { taskLog, answers, waitForReads, settle } = await setUpLog();
    taskLog.open('task-1');
    await waitForReads(1);
    answers[0]?.resolve('Line 1');
    await settle();

    taskLog.open('task-1');
    await waitForReads(2);
    answers[1]?.resolve('Line 1, line 2');
    await settle();

    expect(taskLog.log.value?.parts).toEqual(['Line 1', ', line 2']);
  });

  it('gives why the log cannot be read in its place, until a read works', async () => {
    const { taskLog, answers, waitForReads, settle } = await setUpLog();
    taskLog.open('task-1');
    await waitForReads(1);
    answers[0]?.reject(new Error('Unreadable'));
    await settle();
    const failed = taskLog.log.value;

    taskLog.open('task-1');
    await waitForReads(2);
    answers[1]?.resolve('Done');
    await settle();

    expect({ failed, log: taskLog.log.value }).toEqual({
      failed: { taskId: 'task-1', parts: null, error: new Error('Unreadable') },
      log: { taskId: 'task-1', parts: ['Done'], error: null },
    });
  });

  it('reads the log again each second while its task runs, and no more once the run ends', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const runningTaskId = shallowRef<string | null>('task-1');
    const { taskLog, answers, waitForReads, settle } = await setUpLog((taskId) => taskId === runningTaskId.value);
    taskLog.open('task-1');
    await waitForReads(1);
    answers[0]?.resolve('Line 1');
    await settle();

    vi.advanceTimersByTime(1000);
    await waitForReads(2);
    answers[1]?.resolve('Line 1, line 2');
    await settle();
    const whileRunning = taskLog.log.value?.parts;
    runningTaskId.value = null;
    await nextTick();
    vi.advanceTimersByTime(5000);
    await nextTick();

    expect({ whileRunning, reads: answers.length }).toEqual({ whileRunning: ['Line 1', ', line 2'], reads: 2 });
  });

  it('follows the run of its task that starts, then ends', async () => {
    const { app, devaim, taskLog, answers, waitForReads, settle } = await setUpLog();
    const task = generateTaskView();
    const startedAt = '2026-12-22T10:00:00.000Z';
    const running: TaskView = { ...task, lastRun: { status: 'running', startedAt } };
    app.data.queryClient.setQueryData(tasksQuery(devaim).queryKey, [task]);
    taskLog.open(task.id);
    await waitForReads(1);
    answers[0]?.resolve('Yesterday');
    await settle();

    devaim.emit('taskUpdated', running);
    await waitForReads(2);
    answers[1]?.resolve('Line 1');
    await settle();
    const whileRunning = taskLog.log.value?.parts;
    devaim.emit('taskUpdated', { ...running, lastRun: { status: 'succeeded', startedAt } });
    await waitForReads(3);
    answers[2]?.resolve('Line 1, done');
    await settle();

    expect({ whileRunning, onceEnded: taskLog.log.value?.parts }).toEqual({ whileRunning: ['Line 1'], onceEnded: ['Line 1', ', done'] });
  });
});
