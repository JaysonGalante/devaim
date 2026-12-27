import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { type MockInstance, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import { formatDateTime } from '#renderer/shared/i18n/index.ts';
import type { InvokeApi, ModelList, TaskFields, TaskView } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateIssue } from '#test-support/generators/issue.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateTaskView } from '#test-support/generators/scheduled-task.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { ScheduledTasksView } from '../index.ts';

const HOUR_MS = 60 * 60 * 1000;
const fromNow = (hours: number) => new Date(Date.now() + hours * HOUR_MS).toISOString();
const PROJECT = generateProject({ issue: generateIssue({ title: 'CSV import' }) });
const GPT = generateModelInfo({ name: 'GPT-5', variants: ['low', 'high'] });
const NEXT_RUN = fromNow(73);
const RELEASE = generateTaskView({
  name: 'Monday release',
  projectId: PROJECT.id,
  model: GPT.id,
  variant: 'high',
  isAutoApproved: true,
  nextRunAt: NEXT_RUN,
  lastRun: { status: 'succeeded', startedAt: fromNow(-2), logPath: '/log' },
});
const DIGEST = generateTaskView({ name: 'Digest', model: 'openai/old', isEnabled: false, nextRunAt: null });
let scrollIntoView: MockInstance<Element['scrollIntoView']>;

beforeEach(() => {
  scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');
});

afterEach(() => {
  vi.useRealTimers();
});

// Mounts the view as the shell does, on a main process that keeps the tasks given, or that answers the calls given.
async function drawTasks({
  tasks = [RELEASE, DIGEST],
  models = generateModelList({ models: [GPT] }),
  language = 'en',
  ...calls
}: { tasks?: TaskView[]; models?: ModelList; language?: Language } & Partial<InvokeApi> = {}) {
  let stored = tasks;
  const save = (task: TaskView) => {
    stored = stored.some(({ id }) => id === task.id) ? stored.map((each) => (each.id === task.id ? task : each)) : [...stored, task];
    return Promise.resolve(task);
  };
  const devaim = createFakeDevaim({
    listTasks: () => Promise.resolve(stored),
    listModels: () => Promise.resolve(models),
    createTask: (fields: TaskFields) => save(generateTaskView(fields)),
    updateTask: (taskId, changes) => save({ ...generateTaskView(stored.find(({ id }) => id === taskId)), ...changes }),
    deleteTask: (taskId) => {
      stored = stored.filter(({ id }) => id !== taskId);
      return Promise.resolve(true);
    },
    runTask: () => Promise.resolve(),
    readTaskLog: () => Promise.resolve('Released.'),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  const { host, mounted } = await app.mountScreen(ScheduledTasksView, { lastShow: {} });
  const settle = async () => {
    await vi.waitFor(() => {
      expect(app.data.queryClient.isFetching()).toBe(0);
    });
    await nextTick();
  };
  await settle();
  return { host, mounted, devaim, settle };
}

function findCard(name: string): HTMLElement {
  return screen.getByRole('article', { name: new RegExp(`^${name}`) });
}

function findButton(name: string, label: string): HTMLElement {
  return within(findCard(name)).getByRole('button', { name: label });
}

function readCard(name: string) {
  const card = within(findCard(name));
  return {
    heading: card.getByRole('heading', { level: 3 }).textContent,
    lines: [...findCard(name).querySelectorAll('p')].map((line) => line.textContent),
    facts: card.getAllByRole('definition').map((fact) => fact.textContent.trim()),
  };
}

function listVisibleAlerts(): Array<string | null> {
  return screen.queryAllByRole('alert').map((alert) => alert.textContent);
}

async function openDialog(name: string | null): Promise<HTMLElement> {
  await userEvent.click(name ? findButton(name, 'Edit') : screen.getByRole('button', { name: 'New task' }));
  return screen.getByRole('dialog', { name: name ? 'Edit the scheduled task' : 'New scheduled task' });
}

function readControl(dialog: HTMLElement, name: string): string {
  return within(dialog).getByRole<HTMLInputElement | HTMLSelectElement>('combobox', { name }).value;
}

describe('the scheduled tasks', () => {
  it.each<{ language: Language; release: ReturnType<typeof readCard>; digest: ReturnType<typeof readCard> }>([
    {
      language: 'en',
      release: {
        heading: 'Monday release',
        lines: ['Every Monday at 12:00', `Runs in the project "CSV import" · ${GPT.id} (high effort) · auto-approves permissions`],
        facts: [`${formatDateTime(NEXT_RUN, 'en')} (in 3 days)`, 'Succeeded 2 hours ago'],
      },
      digest: {
        heading: 'DigestPaused',
        lines: ['Every Monday at 12:00', 'Runs in the repository · openai/old', 'openai/old is not available. Pick another model.'],
        facts: ['None', 'Never'],
      },
    },
    {
      language: 'fr',
      release: {
        heading: 'Monday release',
        lines: [
          'Chaque lundi à 12:00',
          `S'exécute dans le projet «\u00a0CSV import\u00a0» · ${GPT.id} (effort high) · approuve automatiquement les permissions`,
        ],
        facts: [`${formatDateTime(NEXT_RUN, 'fr')} (dans 3 jours)`, 'Réussie il y a 2 heures'],
      },
      digest: {
        heading: 'DigestEn pause',
        lines: [
          'Chaque lundi à 12:00',
          "S'exécute dans le dépôt · openai/old",
          "openai/old n'est pas disponible. Choisissez un autre modèle.",
        ],
        facts: ['Aucune', 'Jamais'],
      },
    },
  ])(
    'shows when and where each task runs, its runs and the warning about its model, in $language',
    async ({ language, release, digest }) => {
      await drawTasks({ language });

      expect({ release: readCard('Monday release'), digest: readCard('Digest') }).toEqual({ release, digest });
    },
  );

  it('says when a missed run was due', async () => {
    await drawTasks({ tasks: [{ ...DIGEST, lastRun: { status: 'missed', scheduledFor: fromNow(-3) } }] });

    expect(readCard('Digest').facts[1]).toBe('Missed 3 hours ago');
  });

  // The styles of the window read these classes, and the places of the error, the list and the log in the body.
  it('draws what the styles of the window read', async () => {
    const { host } = await drawTasks();
    await userEvent.click(findButton('Monday release', 'Log'));
    await screen.findByLabelText('Run log');
    const describeChildren = (element: Element | null) =>
      [...(element?.children ?? [])].map((child) => [child.tagName, ...child.classList].join('.').toLowerCase());

    expect({
      view: describeChildren(host),
      body: describeChildren(host.querySelector('.panel-scroll.tasks-body')),
      list: describeChildren(host.querySelector('.task-list')),
      active: describeChildren(findCard('Monday release')),
      paused: describeChildren(findCard('Digest').querySelector('.task-main')),
      pill: within(findCard('Monday release')).getByText('Succeeded').className,
      log: screen.getByLabelText('Run log').className,
    }).toEqual({
      view: ['section.tasks-view'],
      body: ['p.form-error', 'div.task-list', 'section.card'],
      list: ['article.card.task-card', 'article.card.task-card.is-paused'],
      active: ['div.task-main', 'dl.task-facts', 'div.task-actions'],
      paused: ['div.card-header', 'p', 'p.muted', 'p.model-warning'],
      pill: 'pill tone-success',
      log: 'log-view',
    });
  });

  it('says how to start when there is no task, once the tasks are read', async () => {
    const { call: listTasks, answers } = answerWhenTold<[], TaskView[]>();
    const devaim = createFakeDevaim({ listTasks, listModels: () => Promise.resolve(generateModelList()) });
    await createScreenApp({ devaim }).mountScreen(ScheduledTasksView, { lastShow: {} });
    const saidBeforeRead = screen.queryByText(/^No scheduled task yet\./);

    answers[0]?.resolve([]);

    expect(await screen.findByText(/^No scheduled task yet\. A task runs a prompt with OpenCode/)).toBeDefined();
    expect(saidBeforeRead).toBeNull();
  });

  it('says how far each run is as time passes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const lastRun = { status: 'succeeded' as const, startedAt: fromNow(0) };
    await drawTasks({ tasks: [{ ...RELEASE, nextRunAt: fromNow(0.5), lastRun }] });
    const readTimes = () => readCard('Monday release').facts.map((fact) => fact.replace(/^.*\(|\)$/g, ''));
    const atFirst = readTimes();

    vi.advanceTimersByTime(5 * 60_000);
    await nextTick();

    expect({ atFirst, later: readTimes() }).toEqual({
      atFirst: ['in 30 minutes', 'Succeeded just now'],
      later: ['in 25 minutes', 'Succeeded 5 minutes ago'],
    });
  });

  it('reads the tasks once as it mounts, then again each time the shell shows it', async () => {
    const { mounted, devaim, settle } = await drawTasks();
    const readsOnMount = devaim.listTasks.mock.calls.length;

    mounted.update({ lastShow: {} });
    await nextTick();
    await settle();

    expect({ readsOnMount, reads: devaim.listTasks.mock.calls.length }).toEqual({ readsOnMount: 1, reads: 2 });
  });

  it('pauses a task that is active, and resumes one that is paused, with the focus kept on the button', async () => {
    const { devaim } = await drawTasks();

    await userEvent.click(findButton('Monday release', 'Pause'));
    await userEvent.click(findButton('Digest', 'Resume'));
    const pause = await within(findCard('Digest')).findByRole('button', { name: 'Pause' });

    expect({ calls: devaim.updateTask.mock.calls, isFocused: document.activeElement === pause }).toEqual({
      calls: [
        [RELEASE.id, { isEnabled: false }],
        [DIGEST.id, { isEnabled: true }],
      ],
      isFocused: true,
    });
  });

  it('keeps Run now off, with its focus, while its task starts and runs', async () => {
    const { call: runTask, answers } = answerWhenTold<[string], undefined>();
    const { devaim, settle } = await drawTasks({ runTask });
    const isOff = (name: string) => findButton(name, 'Run now').getAttribute('aria-disabled') === 'true';

    await userEvent.click(findButton('Monday release', 'Run now'));
    const whileStarting = { release: isOff('Monday release'), digest: isOff('Digest') };
    devaim.emit('taskUpdated', { ...RELEASE, lastRun: { status: 'running', startedAt: new Date().toISOString() } });
    answers[0]?.resolve(undefined);
    await settle();
    const whileRunning = isOff('Monday release');
    const isFocused = document.activeElement === findButton('Monday release', 'Run now');
    devaim.emit('taskUpdated', { ...RELEASE, lastRun: { status: 'failed', startedAt: new Date().toISOString() } });
    await settle();

    expect({ whileStarting, whileRunning, isFocused, onceEnded: isOff('Monday release'), calls: devaim.runTask.mock.calls }).toEqual({
      whileStarting: { release: true, digest: false },
      whileRunning: true,
      isFocused: true,
      onceEnded: false,
      calls: [[RELEASE.id]],
    });
  });

  it('keeps Run now off for a task that the schedule runs', async () => {
    await drawTasks({ tasks: [{ ...RELEASE, lastRun: { status: 'running', startedAt: fromNow(0) } }, DIGEST] });

    expect(['Monday release', 'Digest'].map((name) => findButton(name, 'Run now').getAttribute('aria-disabled'))).toEqual(['true', null]);
  });

  it('shows why a change failed, scrolls to it, and says it again when the same change fails again', async () => {
    await drawTasks({ updateTask: () => Promise.reject(new Error('Disk full')) });

    await userEvent.click(findButton('Digest', 'Resume'));
    const first = await screen.findByRole('alert');
    await vi.waitFor(() => {
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    });
    const failed = { text: first.textContent, isScrolledTo: scrollIntoView.mock.contexts[0] === first, how: scrollIntoView.mock.calls[0] };
    await userEvent.click(findButton('Digest', 'Resume'));
    await vi.waitFor(() => {
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
    });

    expect(failed).toEqual({ text: 'Disk full', isScrolledTo: true, how: [{ block: 'nearest' }] });
    expect(screen.getByRole('alert')).not.toBe(first);
  });

  it('shows why the tasks cannot be read, without saying that there is none', async () => {
    await drawTasks({ listTasks: () => Promise.reject(new Error('Unreadable')) });

    expect({ alerts: listVisibleAlerts(), isSaidEmpty: screen.queryByText(/^No scheduled task yet\./) !== null }).toEqual({
      alerts: ['Unreadable'],
      isSaidEmpty: false,
    });
  });

  // The title of a card is a third-level heading right under the one of the view, as in the old screen.
  it('has no accessibility violations but the level of its headings, with a log and the dialog open', async () => {
    const { host, settle } = await drawTasks();
    await userEvent.click(findButton('Monday release', 'Log'));
    await settle();
    const dialog = await openDialog('Monday release');

    const violations = [...(await listAxeViolations(host)), ...(await listAxeViolations(dialog))];

    expect(violations.map((violation) => violation.split(':')[0])).toEqual(['heading-order']);
  });
});

describe('the log of a task', () => {
  it('shows under the tasks, named by its task, and scrolls into view when the user opens it', async () => {
    await drawTasks({ tasks: [DIGEST, RELEASE] });

    await userEvent.click(findButton('Monday release', 'Log'));
    const log = await screen.findByLabelText('Run log');
    await vi.waitFor(() => {
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    });

    expect({
      text: log.textContent,
      isFocusable: log.tabIndex,
      heading: screen.getByRole('heading', { name: 'Last run of "Monday release"' }).textContent,
      scrolls: [scrollIntoView.mock.contexts[0] === log.closest('section.card'), scrollIntoView.mock.calls[0]],
    }).toEqual({ text: 'Released.', isFocusable: 0, heading: 'Last run of "Monday release"', scrolls: [true, [{ block: 'nearest' }]] });
  });

  it('leaves the page where it is when it opens as a run ends', async () => {
    const { devaim } = await drawTasks();

    await userEvent.click(findButton('Monday release', 'Run now'));
    devaim.emit('taskUpdated', { ...RELEASE, lastRun: { status: 'succeeded', startedAt: new Date().toISOString(), logPath: '/log' } });
    await screen.findByLabelText('Run log');
    await nextTick();

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('scrolls once for each click on Log, not each time the log changes', async () => {
    const { devaim, settle } = await drawTasks();
    await userEvent.click(findButton('Monday release', 'Log'));
    await vi.waitFor(() => {
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
    });

    devaim.emit('taskUpdated', { ...RELEASE, lastRun: { status: 'running', startedAt: new Date().toISOString(), logPath: '/log' } });
    await nextTick();
    await settle();
    const { calls } = devaim.readTaskLog.mock;
    const scrollsAfterAChange = scrollIntoView.mock.calls.length;
    await userEvent.click(findButton('Monday release', 'Log'));
    await vi.waitFor(() => {
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
    });

    expect({ scrollsAfterAChange, reads: calls.length }).toEqual({ scrollsAfterAChange: 1, reads: 3 });
  });

  it('leaves the page where it is as a run ends after the user closed a log while another one was read', async () => {
    const other = generateTaskView({ name: 'Other', lastRun: RELEASE.lastRun });
    const { call: readTaskLog, answers } = answerWhenTold<[string], string | null>();
    const { devaim, settle } = await drawTasks({ tasks: [RELEASE, other], readTaskLog });
    await userEvent.click(findButton('Monday release', 'Log'));
    answers[0]?.resolve('First');
    await screen.findByLabelText('Run log');
    await userEvent.click(findButton('Other', 'Log'));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    answers[1]?.resolve('Second');
    await settle();
    scrollIntoView.mockClear();
    readTaskLog.mockResolvedValue('Third');

    await userEvent.click(findButton('Monday release', 'Run now'));
    devaim.emit('taskUpdated', { ...RELEASE, lastRun: { status: 'succeeded', startedAt: fromNow(0), logPath: '/log' } });
    await screen.findByLabelText('Run log');
    await nextTick();

    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('adds what the run writes after the text that the log already shows', async () => {
    const readTaskLog = vi.fn<InvokeApi['readTaskLog']>().mockResolvedValueOnce('Line 1\n').mockResolvedValue('Line 1\nLine 2\n');
    await drawTasks({ readTaskLog });
    await userEvent.click(findButton('Monday release', 'Log'));
    const log = await screen.findByLabelText('Run log');
    const findFirstLine = () => [...log.childNodes].find(({ nodeValue }) => nodeValue === 'Line 1\n');
    const firstLine = findFirstLine();

    await userEvent.click(findButton('Monday release', 'Log'));
    await vi.waitFor(() => {
      expect(log.textContent).toBe('Line 1\nLine 2\n');
    });

    expect({ isFound: firstLine !== undefined, isSameText: findFirstLine() === firstLine }).toEqual({ isFound: true, isSameText: true });
  });

  it('is off for a task that never ran, or whose last run wrote no log', async () => {
    const missed = generateTaskView({ name: 'Missed', lastRun: { status: 'missed', scheduledFor: fromNow(-1) } });
    await drawTasks({ tasks: [RELEASE, DIGEST, missed] });

    const areOff = ['Monday release', 'Digest', 'Missed'].map((name) => (findButton(name, 'Log') as HTMLButtonElement).disabled);

    expect(areOff).toEqual([false, true, true]);
  });

  it('says that the run wrote none', async () => {
    await drawTasks({ readTaskLog: () => Promise.resolve(null) });

    await userEvent.click(findButton('Monday release', 'Log'));

    expect((await screen.findByLabelText('Run log')).textContent).toBe('No log for this run.');
  });

  it('says why it cannot be read, in its place', async () => {
    await drawTasks({ readTaskLog: () => Promise.reject(new Error('Unreadable')) });

    await userEvent.click(findButton('Monday release', 'Log'));
    const alert = await screen.findByRole('alert');

    expect({
      text: alert.textContent,
      isInItsCard: alert.closest('section.card') !== null,
      log: screen.queryByLabelText('Run log'),
    }).toEqual({
      text: 'Unreadable',
      isInItsCard: true,
      log: null,
    });
  });

  it('gives the focus back to its button as it closes, without scrolling the page', async () => {
    await drawTasks();
    await userEvent.click(findButton('Monday release', 'Log'));
    await screen.findByLabelText('Run log');
    const button = findButton('Monday release', 'Log');
    const focus = vi.spyOn(button, 'focus');

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect({
      log: screen.queryByLabelText('Run log'),
      isFocused: document.activeElement === button,
      options: focus.mock.calls.at(-1),
    }).toEqual({ log: null, isFocused: true, options: [{ preventScroll: true }] });
  });
});

describe('deleting a task', () => {
  const tasks = ['First', 'Second', 'Third'].map((name) => generateTaskView({ name }));

  it.each([
    { deleted: 'Second', focused: 'Third' },
    { deleted: 'Third', focused: 'Second' },
  ])('gives the focus to the Delete of the task that takes its place, else of the last one: $deleted', async ({ deleted, focused }) => {
    await drawTasks({ tasks });
    const next = findButton(focused, 'Delete');
    const focus = vi.spyOn(next, 'focus');

    await userEvent.click(findButton(deleted, 'Delete'));

    await vi.waitFor(() => {
      expect(document.activeElement).toBe(next);
    });
    expect({ isListed: screen.queryByRole('article', { name: deleted }) !== null, options: focus.mock.calls }).toEqual({
      isListed: false,
      options: [[undefined]],
    });
  });

  it('takes the task out of the list at once, and leaves the focus where the user went while the tasks are read again', async () => {
    const { call: readAgain, answers } = answerWhenTold<[], TaskView[]>();
    const listTasks = vi.fn<InvokeApi['listTasks']>().mockResolvedValueOnce(tasks).mockImplementation(readAgain);
    await drawTasks({ tasks, listTasks });

    await userEvent.click(findButton('First', 'Delete'));
    await vi.waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    await nextTick();
    const listed = screen.getAllByRole('article').length;
    findButton('Third', 'Edit').focus();
    answers[0]?.resolve(tasks.slice(1));
    await new Promise((resolve) => setTimeout(resolve));

    expect({ listed, isFocusKept: document.activeElement === findButton('Third', 'Edit') }).toEqual({ listed: 2, isFocusKept: true });
  });

  it('gives the focus to New task once none is left', async () => {
    await drawTasks({ tasks: tasks.slice(0, 1) });

    await userEvent.click(findButton('First', 'Delete'));

    await vi.waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'New task' }));
    });
  });

  it('leaves the focus where it is when the user does not confirm', async () => {
    const { call: deleteTask, answers } = answerWhenTold<[string], boolean>();
    await drawTasks({ tasks, deleteTask });
    await userEvent.click(findButton('First', 'Delete'));

    findButton('Second', 'Edit').focus();
    answers[0]?.resolve(false);
    // All that follows the answer ends before a timer does.
    await new Promise((resolve) => setTimeout(resolve));

    expect(document.activeElement).toBe(findButton('Second', 'Edit'));
  });

  it('closes its log with it', async () => {
    await drawTasks();
    await userEvent.click(findButton('Monday release', 'Log'));
    await screen.findByLabelText('Run log');

    await userEvent.click(findButton('Monday release', 'Delete'));

    await vi.waitFor(() => {
      expect(screen.queryByLabelText('Run log')).toBeNull();
    });
  });
});

describe('the dialog of a task', () => {
  it('creates a task from what the user fills in, then closes and lists it', async () => {
    const { devaim } = await drawTasks({ tasks: [] });
    const dialog = await openDialog(null);
    const form = within(dialog);

    await userEvent.type(form.getByRole('textbox', { name: 'Name' }), 'Monday release');
    await userEvent.type(form.getByRole('textbox', { name: 'Prompt' }), 'List the flags.');
    await userEvent.selectOptions(form.getByRole('combobox', { name: 'Run in' }), 'Project: CSV import');
    await userEvent.click(form.getByRole('checkbox', { name: 'Thu' }));
    await userEvent.clear(form.getByLabelText('At'));
    await userEvent.type(form.getByLabelText('At'), '09:30');
    await userEvent.selectOptions(form.getByRole('combobox', { name: 'Model' }), 'GPT-5');
    await userEvent.selectOptions(form.getByRole('combobox', { name: 'Effort' }), 'High');
    await userEvent.click(form.getByRole('checkbox', { name: 'Auto-approve tool permissions' }));
    await userEvent.click(form.getByRole('button', { name: 'Create task' }));
    await screen.findByRole('article', { name: 'Monday release' });

    expect({ calls: devaim.createTask.mock.calls, dialog: screen.queryByRole('dialog') }).toEqual({
      calls: [
        [
          {
            name: 'Monday release',
            prompt: 'List the flags.',
            projectId: PROJECT.id,
            schedule: { kind: 'weekly', days: [1, 4], time: '09:30' },
            model: GPT.id,
            variant: 'high',
            isAutoApproved: true,
            isEnabled: true,
          },
        ],
      ],
      dialog: null,
    });
  });

  it('shows the fields of the kind of schedule chosen only, and keeps what the other kind holds', async () => {
    await drawTasks();
    const form = within(await openDialog(null));
    const listFields = () => ['At', 'Date'].filter((label) => form.queryByLabelText(label) !== null);
    await userEvent.click(form.getByRole('checkbox', { name: 'Fri' }));
    const hasDays = () => form.queryByRole('group', { name: 'Days' }) !== null;
    const weekly = { fields: listFields(), days: hasDays() };

    await userEvent.click(form.getByRole('radio', { name: 'Once' }));
    const once = { fields: listFields(), days: hasDays() };
    await userEvent.click(form.getByRole('radio', { name: 'Every week' }));

    const checked = form.getAllByRole<HTMLInputElement>('checkbox', { checked: true }).map(({ labels }) => labels?.[0]?.textContent.trim());
    expect({ weekly, once, checked }).toEqual({
      weekly: { fields: ['At'], days: true },
      once: { fields: ['Date'], days: false },
      checked: ['Mon', 'Fri'],
    });
  });

  it('edits a task from what it holds, with the reason of a warning, and closes without a change on Escape', async () => {
    const { devaim } = await drawTasks();
    const dialog = await openDialog('Digest');
    const held = {
      name: within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Name' }).value,
      prompt: within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Prompt' }).value,
      runIn: readControl(dialog, 'Run in'),
      model: readControl(dialog, 'Model'),
      warning: within(dialog).getByText('openai/old is not available. Pick another model.').hidden,
      buttons: within(dialog)
        .getAllByRole('button')
        .map((button) => button.textContent.trim()),
    };

    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Name' }), ' of the week');
    dialog.dispatchEvent(new Event('close'));
    await nextTick();

    expect({ held, dialog: screen.queryByRole('dialog'), calls: devaim.updateTask.mock.calls }).toEqual({
      held: { name: 'Digest', prompt: DIGEST.prompt, runIn: '', model: 'openai/old', warning: false, buttons: ['Cancel', 'Save'] },
      dialog: null,
      calls: [],
    });
  });

  it('keeps a model that is not listed in the list while the user tries others', async () => {
    await drawTasks();
    const model = within(await openDialog('Digest')).getByRole<HTMLSelectElement>('combobox', { name: 'Model' });

    await userEvent.selectOptions(model, 'GPT-5');

    expect([...model.options].map(({ value }) => value)).toEqual(['', 'openai/old', GPT.id]);
  });

  it('says what is missing under its fields, stays open, and says it again at the next try', async () => {
    await drawTasks();
    const form = within(await openDialog('Monday release'));

    await userEvent.click(form.getByRole('checkbox', { name: 'Mon' }));
    await userEvent.click(form.getByRole('button', { name: 'Save' }));
    const first = await form.findByRole('alert');
    const said = first.textContent;
    await userEvent.click(form.getByRole('button', { name: 'Save' }));

    expect({ said, saidAgain: form.getByRole('alert').textContent, isDrawnAfresh: form.getByRole('alert') !== first }).toEqual({
      said: 'Pick at least one day.',
      saidAgain: 'Pick at least one day.',
      isDrawnAfresh: true,
    });
  });

  it('keeps what the user typed when devaim pauses the task meanwhile, and saves the task as a paused one', async () => {
    const task = generateTaskView({ name: 'Once', schedule: { kind: 'once', at: '2099-12-24T10:15' } });
    const { devaim } = await drawTasks({ tasks: [task] });
    const form = within(await openDialog('Once'));

    await userEvent.type(form.getByRole('textbox', { name: 'Name' }), ' more');
    devaim.emit('taskUpdated', { ...task, isEnabled: false });
    await nextTick();
    await userEvent.click(form.getByRole('button', { name: 'Save' }));

    expect(devaim.updateTask.mock.calls[0]?.[1]).toMatchObject({ name: 'Once more', isEnabled: false });
  });

  it('has the browser ask for a name and a prompt left empty', async () => {
    await drawTasks();

    const form = within(await openDialog(null));

    const fields = ['Name', 'Prompt'].map((name) => form.getByRole<HTMLInputElement>('textbox', { name }));
    expect(fields.map(({ required }) => required)).toEqual([true, true]);
  });

  it('explains what Auto-approve does with its checkbox', async () => {
    await drawTasks();

    const form = within(await openDialog(null));

    expect(
      form.getByRole('checkbox', { name: 'Auto-approve tool permissions', description: /^A scheduled run cannot ask you\./ }),
    ).toBeDefined();
  });

  // The styles of the window read these classes.
  it('draws what the styles of the window read', async () => {
    await drawTasks();
    const dialog = await openDialog(null);
    const describeClasses = (elements: Iterable<Element>) => [...elements].map(({ className }) => className);

    expect({
      fields: describeClasses(dialog.querySelector('form')?.children ?? []),
      legends: describeClasses(dialog.querySelectorAll('legend')),
      schedule: describeClasses(dialog.querySelector('.schedule-fields')?.children ?? []),
      narrow: describeClasses(dialog.querySelectorAll('input[type="time"]')),
    }).toEqual({
      fields: ['dialog-title', 'field', 'field', 'field', 'field', 'field', 'field', 'form-error', 'dialog-footer'],
      legends: ['field-label', 'field-label is-spaced'],
      schedule: ['checkbox-row', 'field-inline'],
      narrow: ['input input-narrow'],
    });
  });

  it('holds its buttons and Escape while it saves, then closes with the focus back on Edit', async () => {
    const { call: updateTask, answers } = answerWhenTold<Parameters<InvokeApi['updateTask']>, TaskView>();
    await drawTasks({ updateTask });
    const dialog = await openDialog('Monday release');
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    const save = within(dialog).getByRole('button', { name: 'Save' });

    await userEvent.click(save);
    await userEvent.click(cancel);
    const cancelEvent = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancelEvent);
    const whileSaving = {
      isOpen: screen.queryByRole('dialog') !== null,
      busy: [cancel, save].map((button) => button.getAttribute('aria-disabled')),
      isEscapeHeld: cancelEvent.defaultPrevented,
    };
    answers[0]?.resolve({ ...RELEASE, name: 'Renamed' });
    await screen.findByRole('article', { name: 'Renamed' });
    await nextTick();

    expect({
      whileSaving,
      dialog: screen.queryByRole('dialog'),
      isFocused: document.activeElement === findButton('Renamed', 'Edit'),
    }).toEqual({
      whileSaving: { isOpen: true, busy: ['true', 'true'], isEscapeHeld: true },
      dialog: null,
      isFocused: true,
    });
  });

  it('reads the tasks again with the one it creates when they could not be read', async () => {
    const created = generateTaskView({ name: 'Monday release' });
    const listTasks = vi.fn<InvokeApi['listTasks']>().mockRejectedValueOnce(new Error('Unreadable')).mockResolvedValue([created]);
    await drawTasks({ listTasks, createTask: () => Promise.resolve(created) });
    const form = within(await openDialog(null));

    await userEvent.type(form.getByRole('textbox', { name: 'Name' }), 'Monday release');
    await userEvent.type(form.getByRole('textbox', { name: 'Prompt' }), 'List the flags.');
    await userEvent.click(form.getByRole('button', { name: 'Create task' }));

    expect(await screen.findByRole('article', { name: 'Monday release' })).toBeDefined();
    expect(listVisibleAlerts()).toEqual([]);
  });
});
