import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import { modelsQuery } from '#renderer/agents/index.ts';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { InvokeApi, TaskView } from '#shared/contract';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateTaskView } from '#test-support/generators/scheduled-task.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useScheduledTasks } from './use-scheduled-tasks.ts';

const PROJECT = generateProject();
const GPT = generateModelInfo();
const BEFORE = '2026-12-21T12:00:00.000Z';
const NOW = '2026-12-22T12:00:00.000Z';
const TASK = generateTaskView({ lastRun: { status: 'succeeded', startedAt: BEFORE, logPath: '/log' } });
const OTHER = generateTaskView();
const withRun = (task: TaskView, status: 'running' | 'succeeded' | 'failed'): TaskView => ({
  ...task,
  lastRun: { status, startedAt: NOW, logPath: '/log' },
});

afterEach(() => {
  vi.useRealTimers();
});

// The scheduled tasks once read. The main process holds TASK and OTHER, unless told, and a log for each.
async function setUpTasks(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim({
    listTasks: () => Promise.resolve([TASK, OTHER]),
    listModels: () => Promise.resolve(generateModelList({ models: [GPT] })),
    readTaskLog: (taskId) => Promise.resolve(`log of ${taskId}`),
    runTask: () => Promise.resolve(),
    ...calls,
  });
  const app = createScreenApp({ devaim });
  const { queryClient } = app.data;
  queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  const screen = await app.mountComposable(() => useScheduledTasks());
  const settle = () =>
    vi.waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
  await settle();
  return { app, devaim, queryClient, screen, settle };
}

// Lets a log that would open have the time to.
async function letLogOpen(settle: () => Promise<unknown>): Promise<void> {
  await nextTick();
  await settle();
  await nextTick();
}

describe('useScheduledTasks', () => {
  it('gives the tasks, live, the projects of the window without reading them again, and no log', async () => {
    const { devaim, screen } = await setUpTasks();
    const read = screen.tasks.value;

    devaim.emit('taskUpdated', { ...OTHER, name: 'Renamed' });

    expect({
      read,
      names: screen.tasks.value?.map(({ name }) => name),
      projects: screen.projects.value,
      projectReads: devaim.listProjects.mock.calls.length,
      log: screen.log.value,
      error: screen.error.value,
    }).toEqual({ read: [TASK, OTHER], names: [TASK.name, 'Renamed'], projects: [PROJECT], projectReads: 0, log: null, error: null });
  });

  it('warns about each task whose model cannot run, live', async () => {
    const unlisted = generateTaskView({ model: 'openai/old' });
    const listed = generateTaskView({ model: GPT.id });
    const { devaim, queryClient, screen } = await setUpTasks({ listTasks: () => Promise.resolve([TASK, unlisted, listed]) });
    const render = createTextRenderer('en');
    const listWarnings = () => [...screen.modelWarnings.value].map(([taskId, warning]) => [taskId, render(warning)]);
    const before = listWarnings();

    queryClient.setQueryData(modelsQuery(devaim).queryKey, generateModelList({ models: [GPT], disabledProviderIds: ['openai'] }));

    const isOff = (model: string) => `${model} is turned off. Pick another model, or turn openai back on in Settings.`;
    expect({ before, after: listWarnings() }).toEqual({
      before: [[unlisted.id, 'openai/old is not available. Pick another model.']],
      after: [
        [unlisted.id, isOff('openai/old')],
        [listed.id, isOff(GPT.id)],
      ],
    });
  });

  it('counts the times from now again each minute, and as soon as a task changes, until its screen goes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(NOW) });
    const devaim = createFakeDevaim({ listTasks: () => Promise.resolve([TASK]), listModels: () => Promise.resolve(generateModelList()) });
    const app = createScreenApp({ devaim });
    let screen: ReturnType<typeof useScheduledTasks> | undefined;
    const { mounted } = await app.mountScreen(
      defineComponent(() => {
        screen = useScheduledTasks();
        return () => null;
      }),
      {},
    );
    await nextTick();
    const start = Date.parse(NOW);
    const read = () => (screen?.now.value ?? 0) - start;

    vi.advanceTimersByTime(59_000);
    const beforeTheMinute = read();
    vi.advanceTimersByTime(1_000);
    const afterTheMinute = read();
    vi.advanceTimersByTime(20_000);
    await vi.waitFor(() => {
      expect(screen?.tasks.value).toBeDefined();
    });
    devaim.emit('taskUpdated', withRun(TASK, 'running'));
    const afterAChange = read();
    mounted.unmount();
    await nextTick();
    vi.advanceTimersByTime(120_000);

    expect({
      beforeTheMinute: beforeTheMinute < 60_000,
      afterTheMinute,
      isFreshAfterAChange: afterAChange >= 80_000,
      onceGone: read(),
    }).toEqual({
      beforeTheMinute: true,
      afterTheMinute: 60_000,
      isFreshAfterAChange: true,
      onceGone: afterAChange,
    });
  });

  it('says why a change failed until the next one starts, before why the last read failed', async () => {
    const listTasks = vi.fn<InvokeApi['listTasks']>().mockResolvedValueOnce([TASK]).mockRejectedValue(new Error('Unreadable'));
    const { call: updateTask, answers } = answerWhenTold<Parameters<InvokeApi['updateTask']>, TaskView>();
    const { devaim, screen } = await setUpTasks({ listTasks, updateTask });
    const readFailure = () => ({ message: (screen.error.value as Error | null)?.message, failures: screen.failures.value });
    const before = readFailure();

    const refused = screen.setEnabled(TASK.id, false);
    answers[0]?.reject(new Error('Refused'));
    await refused;
    const afterRefusal = readFailure();
    const accepted = screen.setEnabled(TASK.id, false);
    const whileNextRuns = readFailure();
    answers[1]?.resolve({ ...TASK, isEnabled: false });
    await accepted;

    expect({ before, afterRefusal, whileNextRuns, calls: devaim.updateTask.mock.calls }).toEqual({
      before: { message: undefined, failures: 0 },
      afterRefusal: { message: 'Refused', failures: 2 },
      whileNextRuns: { message: 'Unreadable', failures: 2 },
      calls: [
        [TASK.id, { isEnabled: false }],
        [TASK.id, { isEnabled: false }],
      ],
    });
    expect(screen.tasks.value?.[0]?.isEnabled).toBe(false);
  });

  it('runs a task once for two clicks, and tells that it starts until the main process answers', async () => {
    const { call: runTask, answers } = answerWhenTold<[string], undefined>();
    const { devaim, screen } = await setUpTasks({ runTask });

    const runs = [screen.run(TASK), screen.run(TASK), screen.run(OTHER)];
    const starting = [...screen.startingTaskIds.value];
    for (const answer of answers) answer.resolve(undefined);
    await Promise.all(runs);

    expect({ starting, left: [...screen.startingTaskIds.value], calls: devaim.runTask.mock.calls }).toEqual({
      starting: [TASK.id, OTHER.id],
      left: [],
      calls: [[TASK.id], [OTHER.id]],
    });
  });

  it('opens the log of the run asked for once it ends, not while it runs, nor for a run of the schedule', async () => {
    const { devaim, screen, settle } = await setUpTasks();

    devaim.emit('taskUpdated', withRun(OTHER, 'succeeded'));
    await letLogOpen(settle);
    const afterScheduledRun = screen.log.value;
    await screen.run(TASK);
    devaim.emit('taskUpdated', withRun(TASK, 'running'));
    await letLogOpen(settle);
    const whileRunning = screen.log.value;
    devaim.emit('taskUpdated', withRun(TASK, 'succeeded'));
    await letLogOpen(settle);

    expect({ afterScheduledRun, whileRunning, taskId: screen.log.value?.taskId }).toEqual({
      afterScheduledRun: null,
      whileRunning: null,
      taskId: TASK.id,
    });
  });

  it('follows the log open while its task runs, and not the one of a task that does not', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { devaim, screen, settle } = await setUpTasks({ listTasks: () => Promise.resolve([withRun(TASK, 'running'), OTHER]) });
    const countReads = async (taskId: string) => {
      screen.showLog(taskId);
      await letLogOpen(settle);
      const before = devaim.readTaskLog.mock.calls.length;
      vi.advanceTimersByTime(1000);
      await letLogOpen(settle);
      return devaim.readTaskLog.mock.calls.length - before;
    };

    expect({ running: await countReads(TASK.id), other: await countReads(OTHER.id) }).toEqual({ running: 1, other: 0 });
  });

  it('opens the log of a run that fails before the main process answers that it started', async () => {
    const { call: runTask, answers } = answerWhenTold<[string], undefined>();
    const { devaim, screen, settle } = await setUpTasks({ runTask });

    const run = screen.run(TASK);
    devaim.emit('taskUpdated', withRun(TASK, 'failed'));
    answers[0]?.resolve(undefined);
    await run;
    await letLogOpen(settle);

    expect(screen.log.value).toEqual({ taskId: TASK.id, parts: [`log of ${TASK.id}`], error: null });
  });

  it.each([
    {
      meanwhile: 'opens the log of another task',
      act: ({ showLog }: ReturnType<typeof useScheduledTasks>) => {
        showLog(OTHER.id);
      },
      shown: OTHER.id,
    },
    {
      meanwhile: 'runs another task',
      act: ({ run }: ReturnType<typeof useScheduledTasks>) => {
        void run(OTHER);
      },
      shown: undefined,
    },
  ])('leaves the log of a run closed once it ends when the user $meanwhile', async ({ act, shown }) => {
    const { devaim, screen, settle } = await setUpTasks();
    await screen.run(TASK);

    act(screen);
    devaim.emit('taskUpdated', withRun(TASK, 'succeeded'));
    await letLogOpen(settle);

    expect(screen.log.value?.taskId).toBe(shown);
  });

  it.each([
    { closed: TASK, opensAgain: false },
    { closed: OTHER, opensAgain: true },
  ])('opens the log of a run once it ends after the user closed one: $opensAgain', async ({ closed, opensAgain }) => {
    const { devaim, screen, settle } = await setUpTasks();
    screen.showLog(closed.id);
    await letLogOpen(settle);
    await screen.run(TASK);

    screen.closeLog();
    devaim.emit('taskUpdated', withRun(TASK, 'succeeded'));
    await letLogOpen(settle);

    expect(screen.log.value?.taskId).toBe(opensAgain ? TASK.id : undefined);
  });

  it('opens no log for a run that the main process refused, even once a run of the schedule ends', async () => {
    const { devaim, screen, settle } = await setUpTasks({ runTask: () => Promise.reject(new Error('No project')) });

    await screen.run(TASK);
    devaim.emit('taskUpdated', withRun(TASK, 'succeeded'));
    await letLogOpen(settle);

    expect({ log: screen.log.value, error: screen.error.value, starting: screen.startingTaskIds.value.size }).toEqual({
      log: null,
      error: new Error('No project'),
      starting: 0,
    });
  });

  it.each([
    { meanwhile: 'does nothing else', act: () => undefined, opens: true },
    {
      meanwhile: 'closes a log',
      act: ({ closeLog }: ReturnType<typeof useScheduledTasks>) => {
        closeLog();
      },
      opens: false,
    },
  ])('opens the log of a run after another one was refused, when the user $meanwhile: $opens', async ({ act, opens }) => {
    const { call: runTask, answers } = answerWhenTold<[string], undefined>();
    const { devaim, screen, settle } = await setUpTasks({ runTask });
    screen.showLog(OTHER.id);
    await letLogOpen(settle);
    const first = screen.run(TASK);
    answers[0]?.resolve(undefined);
    await first;

    const refused = screen.run(OTHER);
    act(screen);
    answers[1]?.reject(new Error('No project'));
    await refused;
    devaim.emit('taskUpdated', withRun(TASK, 'succeeded'));
    await letLogOpen(settle);

    expect(screen.log.value?.taskId).toBe(opens ? TASK.id : undefined);
  });

  it('asks to delete a task once for two clicks, and again after the answer', async () => {
    const { call: deleteTask, answers } = answerWhenTold<[string], boolean>();
    const { devaim, screen } = await setUpTasks({ deleteTask });

    const removals = [screen.remove(TASK.id), screen.remove(TASK.id)];
    answers[0]?.resolve(false);
    await Promise.all(removals);
    const callsForTwoClicks = devaim.deleteTask.mock.calls.length;
    void screen.remove(TASK.id);

    expect({ callsForTwoClicks, calls: devaim.deleteTask.mock.calls }).toEqual({ callsForTwoClicks: 1, calls: [[TASK.id], [TASK.id]] });
  });

  it('reads the tasks again when its screen shows again', async () => {
    const { devaim, screen, settle } = await setUpTasks();

    screen.readAgain();
    await nextTick();
    await settle();

    expect(devaim.listTasks).toHaveBeenCalledTimes(2);
  });
});
