import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { InvokeApi, ScheduledTask } from '#shared/contract';
import { generateIssue } from '#test-support/generators/issue.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { itParam } from '#test-support/it-param.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim, listShownConfirmations } from './support/launch-devaim.ts';
import { answerMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { isProcessAlive, listProcessTree } from './support/process-tree.ts';
import { openSettingsSection } from './support/settings-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const RUN_OUTPUT = 'OpenCode test double ran';
const LOG_POLL_MS = 100;
const OPUS = { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5' };
const REMINDERS = generateProject({ issue: generateIssue({ title: 'Reminders by manager' }) });

describe('scheduled tasks', () => {
  it('quits in time during a run, ends the run with every program it started, and shows it as stopped', async () => {
    const task = generateScheduledTask({ name: 'Monday release', isEnabled: false });
    const devaim = await launchWithTasks([task], { environment: { DEVAIM_FAKE_OPENCODE_RUN_HANGS: '1' } });
    await startRun(devaim, task);
    const appProcessIds = listProcessTree(devaim.app.process());
    after(() => killSurvivors(appProcessIds));

    const { hasQuitInTime } = await devaim.restart();

    const survivingProcessIds = appProcessIds.filter(isProcessAlive);
    await openScheduledTasks(devaim);
    const lastRun = await readFact(findCard(devaim, task.name), 'Last run');
    await findButton(devaim, task.name, 'Log').click();
    await findLog(devaim).waitFor();
    assert.deepEqual(
      { hasQuitInTime, survivingProcessIds, lastLogLine: (await findLog(devaim).textContent())?.trimEnd().split('\n').at(-1) },
      { hasQuitInTime: true, survivingProcessIds: [], lastLogLine: 'Stopped because devaim quit.' },
    );
    assert.match(lastRun, /^Stopped\b/);
  });

  it('creates a task with all that its dialog holds, and lists it', async () => {
    const devaim = await launchWithTasks([], { userDataFiles: { 'projects.json': [REMINDERS] } });
    await openScheduledTasks(devaim);
    const isEmptyBefore = await devaim.page.getByText(/^No scheduled task yet\./).isVisible();

    const dialog = await openNewTask(devaim);
    await dialog.getByLabel('Name').fill('  Monday release ');
    await dialog.getByLabel('Prompt').fill('List the feature flags.\nWait for my go.\n');
    await dialog.getByRole('combobox', { name: 'Run in' }).selectOption({ label: 'Project: Reminders by manager' });
    await dialog.getByLabel('Thu', { exact: true }).check();
    await dialog.getByLabel('At', { exact: true }).fill('09:30');
    await chooseModel(dialog, OPUS.name);
    await dialog.getByRole('combobox', { name: 'Effort' }).selectOption({ label: 'High' });
    await dialog.getByLabel('Auto-approve tool permissions').check();
    await dialog.getByRole('button', { name: 'Create task' }).click();
    const card = findCard(devaim, 'Monday release');
    await card.waitFor();

    const [stored] = readStoredTasks(devaim);
    assert.deepEqual(
      {
        isEmptyBefore,
        isEmptyAfter: await devaim.page.getByText(/^No scheduled task yet\./).isVisible(),
        lines: await listParagraphs(card),
        nextRun: /^(Mon|Thu) .+, 09:30 \(.+\)$/.test(await readFact(card, 'Next run')),
        lastRun: await readFact(card, 'Last run'),
        stored: pickFields(stored),
      },
      {
        isEmptyBefore: true,
        isEmptyAfter: false,
        lines: [
          'Every Monday, Thursday at 09:30',
          'Runs in the project "Reminders by manager" · anthropic/claude-opus-5-5 (high effort) · auto-approves permissions',
        ],
        nextRun: true,
        lastRun: 'Never',
        stored: {
          name: 'Monday release',
          prompt: 'List the feature flags.\nWait for my go.',
          projectId: REMINDERS.id,
          schedule: { kind: 'weekly', days: [1, 4], time: '09:30' },
          model: OPUS.id,
          variant: 'high',
          isAutoApproved: true,
          isEnabled: true,
        },
      },
    );
  });

  it('edits a task from what it holds, and keeps the rest of it', async () => {
    const task = generateScheduledTask({
      name: 'Weekly digest',
      prompt: 'Sum up the week.',
      schedule: { kind: 'weekly', days: [1, 2, 3, 4, 5], time: '18:00' },
      model: OPUS.id,
      variant: 'max',
      isAutoApproved: true,
      lastScheduledFor: new Date().toISOString(),
    });
    const other = generateScheduledTask({ name: 'Other task', lastScheduledFor: new Date().toISOString() });
    const devaim = await launchWithTasks([task, other]);
    await openScheduledTasks(devaim);
    const linesBefore = await listParagraphs(findCard(devaim, task.name));

    const dialog = await openTask(devaim, task.name);
    await dialog.getByRole('option', { name: OPUS.name }).waitFor({ state: 'attached' });
    const held = await readDialog(dialog);
    await dialog.getByLabel('Name').fill('Digest');
    await dialog.getByLabel('Once').check();
    await dialog.getByLabel('Date', { exact: true }).fill('2099-12-24T10:15');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    const card = findCard(devaim, 'Digest');
    await card.waitFor();

    assert.deepEqual(
      {
        linesBefore,
        held,
        linesAfter: await listParagraphs(card),
        names: await listNames(devaim),
        stored: readStoredTasks(devaim).map(pickFields),
      },
      {
        linesBefore: [
          'Every working day at 18:00',
          'Runs in the repository · anthropic/claude-opus-5-5 (max effort) · auto-approves permissions',
        ],
        held: {
          name: 'Weekly digest',
          prompt: 'Sum up the week.',
          runIn: 'The repository',
          checked: ['Every week', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Auto-approve tool permissions'],
          time: '18:00',
          model: OPUS.name,
          effort: 'Max',
        },
        linesAfter: [
          'Once, Thu 24 Dec, 10:15',
          'Runs in the repository · anthropic/claude-opus-5-5 (max effort) · auto-approves permissions',
        ],
        names: ['Digest', 'Other task'],
        stored: [{ ...pickFields(task), name: 'Digest', schedule: { kind: 'once', at: '2099-12-24T10:15' } }, pickFields(other)],
      },
    );
  });

  itParam(
    'refuses a task with ${value.missing}, and says so in the dialog',
    [
      {
        missing: 'no day',
        leaveOut: (dialog: Locator) => dialog.getByLabel('Mon', { exact: true }).uncheck(),
        message: 'Pick at least one day.',
      },
      {
        missing: 'no time',
        leaveOut: (dialog: Locator) => dialog.getByLabel('At', { exact: true }).fill(''),
        message: 'Pick the time of the run.',
      },
      {
        missing: 'no date',
        leaveOut: (dialog: Locator) => dialog.getByLabel('Once').check(),
        message: 'Pick the date and time of the run.',
      },
    ],
    async ({ leaveOut, message }) => {
      const devaim = await launchWithTasks([]);
      await openScheduledTasks(devaim);
      const dialog = await openNewTask(devaim);
      await dialog.getByLabel('Name').fill('Monday release');
      await dialog.getByLabel('Prompt').fill('List the feature flags.');

      await leaveOut(dialog);
      await dialog.getByRole('button', { name: 'Create task' }).click();
      const alert = dialog.getByRole('alert').filter({ visible: true });
      await alert.waitFor();

      assert.deepEqual({ alert: await alert.textContent(), stored: readStoredTasks(devaim) }, { alert: message, stored: [] });
    },
  );

  itParam(
    'changes nothing when the user leaves the dialog with ${value.way}, and gives the focus back',
    [
      { way: 'Cancel', leave: (dialog: Locator) => dialog.getByRole('button', { name: 'Cancel' }).click() },
      { way: 'Escape', leave: (dialog: Locator) => dialog.page().keyboard.press('Escape') },
    ],
    async ({ leave }) => {
      const task = generateScheduledTask({ name: 'Weekly digest', isEnabled: false });
      const devaim = await launchWithTasks([task]);
      await openScheduledTasks(devaim);

      const dialog = await openTask(devaim, task.name);
      await dialog.getByLabel('Name').fill('Digest');
      await leave(dialog);
      await dialog.waitFor({ state: 'detached' });

      assert.deepEqual(
        {
          hasFocus: await waitForFocus(findButton(devaim, task.name, 'Edit')),
          names: await listNames(devaim),
          stored: readStoredTasks(devaim).map(({ name }) => name),
        },
        { hasFocus: true, names: ['Weekly digest'], stored: ['Weekly digest'] },
      );
    },
  );

  it('pauses a task, which has no next run then, and resumes it', async () => {
    const task = generateScheduledTask({ name: 'Weekly digest', lastScheduledFor: new Date().toISOString() });
    const devaim = await launchWithTasks([task]);
    await openScheduledTasks(devaim);
    const card = findCard(devaim, task.name);
    const readState = async () => ({
      isPaused: await card.getByText('Paused', { exact: true }).isVisible(),
      hasNextRun: (await readFact(card, 'Next run')) !== 'None',
      isStoredEnabled: readStoredTasks(devaim)[0]?.isEnabled,
    });
    const before = await readState();

    await findButton(devaim, task.name, 'Pause').click();
    await findButton(devaim, task.name, 'Resume').waitFor();
    const paused = await readState();
    await findButton(devaim, task.name, 'Resume').click();
    await findButton(devaim, task.name, 'Pause').waitFor();

    const active = { isPaused: false, hasNextRun: true, isStoredEnabled: true };
    assert.deepEqual(
      { before, paused, resumed: await readState() },
      { before: active, paused: { isPaused: true, hasNextRun: false, isStoredEnabled: false }, resumed: active },
    );
  });

  it('runs a task now, opens its log once it ends, and closes it', async () => {
    const task = generateScheduledTask({ name: 'Weekly digest', prompt: 'Sum up the week.', isEnabled: false });
    const devaim = await launchWithTasks([task]);
    await openScheduledTasks(devaim);
    const card = findCard(devaim, task.name);
    const before = { lastRun: await readFact(card, 'Last run'), isLogOff: await findButton(devaim, task.name, 'Log').isDisabled() };

    await findButton(devaim, task.name, 'Run now').click();
    await findLog(devaim).waitFor();
    const heading = await devaim.page.getByRole('heading', { name: 'Last run of "Weekly digest"', exact: true }).isVisible();
    const after = {
      lastRun: await readFact(card, 'Last run'),
      isLogOff: await findButton(devaim, task.name, 'Log').isDisabled(),
      log: await findLog(devaim).textContent(),
    };
    await devaim.page.getByRole('main').getByRole('button', { name: 'Close', exact: true }).click();

    assert.deepEqual(
      { before, heading, after, isLogShown: await findLog(devaim).isVisible() },
      {
        before: { lastRun: 'Never', isLogOff: true },
        heading: true,
        after: { lastRun: 'Succeeded just now', isLogOff: false, log: `${RUN_OUTPUT}: --standalone\n` },
        isLogShown: false,
      },
    );
  });

  it('says that a task runs, and does not offer to run it again meanwhile', async () => {
    const task = generateScheduledTask({ name: 'Weekly digest', isEnabled: false });
    const other = generateScheduledTask({ name: 'Other task', isEnabled: false });
    const devaim = await launchWithTasks([task, other], { environment: { DEVAIM_FAKE_OPENCODE_RUN_HANGS: '1' } });

    await startRun(devaim, task);
    await findCard(devaim, task.name).getByText('Running', { exact: true }).waitFor();

    assert.deepEqual(
      {
        lastRun: await readFact(findCard(devaim, task.name), 'Last run'),
        isRunOff: await findButton(devaim, task.name, 'Run now').isDisabled(),
        isOtherRunOff: await findButton(devaim, other.name, 'Run now').isDisabled(),
      },
      { lastRun: 'Running just now', isRunOff: true, isOtherRunOff: false },
    );
  });

  it('deletes a task and its log only once the user confirms', async () => {
    const task = generateScheduledTask({ name: 'Weekly digest', isEnabled: false });
    const other = generateScheduledTask({ name: 'Other task', isEnabled: false });
    const devaim = await launchWithTasks([task, other]);
    await openScheduledTasks(devaim);
    await findButton(devaim, task.name, 'Run now').click();
    await findLog(devaim).waitFor();

    await answerNextConfirmation(devaim.app, false);
    await findButton(devaim, task.name, 'Delete').click();
    await waitUntil(async () => (await listShownConfirmations(devaim.app)).length === 1);
    const kept = { names: await listNames(devaim), isLogShown: await findLog(devaim).isVisible() };
    await answerNextConfirmation(devaim.app, true);
    await findButton(devaim, task.name, 'Delete').click();
    await findCard(devaim, task.name).waitFor({ state: 'detached' });

    assert.deepEqual(
      {
        kept,
        left: { names: await listNames(devaim), isLogShown: await findLog(devaim).isVisible() },
        stored: readStoredTasks(devaim).map(({ name }) => name),
        asked: (await listShownConfirmations(devaim.app)).map(({ message, buttons }) => ({ message, buttons })),
      },
      {
        kept: { names: ['Weekly digest', 'Other task'], isLogShown: true },
        left: { names: ['Other task'], isLogShown: false },
        stored: ['Other task'],
        asked: [{ message: 'Delete the scheduled task "Weekly digest"?', buttons: ['Delete task', 'Cancel'] }],
      },
    );
  });

  it('ends the run of a task deleted while it runs, with every program it started, and asks nothing more', async () => {
    const task = generateScheduledTask({ name: 'Weekly digest', isEnabled: false });
    const devaim = await launchWithTasks([task], { environment: { DEVAIM_FAKE_OPENCODE_RUN_HANGS: '1' } });
    const processIdsBefore = listProcessTree(devaim.app.process());
    await startRun(devaim, task);
    await findCard(devaim, task.name).getByText('Running', { exact: true }).waitFor();
    const logPath = readStoredTasks(devaim)[0]?.lastRun?.logPath;
    assert.ok(logPath);
    const runProcessIds = listProcessTree(devaim.app.process()).filter((processId) => !processIdsBefore.includes(processId));
    after(() => killSurvivors(runProcessIds));

    await answerNextConfirmation(devaim.app, true);
    await findButton(devaim, task.name, 'Delete').click();
    await findCard(devaim, task.name).waitFor({ state: 'detached' });
    const readLastLogLine = () => fs.readFileSync(logPath, 'utf8').trimEnd().split('\n').at(-1);
    await waitUntil(() => readLastLogLine() === 'Stopped to delete the task.');

    assert.deepEqual(
      {
        hasStartedPrograms: runProcessIds.length > 0,
        survivingProcessIds: runProcessIds.filter(isProcessAlive),
        lastLogLine: readLastLogLine(),
        asked: (await listShownConfirmations(devaim.app)).map(({ message, detail }) => ({ message, detail })),
        stored: readStoredTasks(devaim),
      },
      {
        hasStartedPrograms: true,
        survivingProcessIds: [],
        lastLogLine: 'Stopped to delete the task.',
        asked: [{ message: 'Delete the scheduled task "Weekly digest"?', detail: 'It is running now. devaim stops the run.' }],
        stored: [],
      },
    );
  });

  it('warns that the model of a task is turned off or not listed, until it can run again', async () => {
    const turnedOff = generateScheduledTask({ name: 'Turned off', model: OPUS.id, isEnabled: false });
    const unlisted = generateScheduledTask({ name: 'Not listed', model: 'anthropic/claude-old', isEnabled: false });
    const devaim = await launchWithTasks([turnedOff, unlisted], { settings: { disabledProviderIds: ['anthropic'] } });
    const off = (model: string) => `${model} is turned off. Pick another model, or turn Claude API back on in Settings.`;
    await openScheduledTasks(devaim);
    await findCard(devaim, turnedOff.name).getByText(off(OPUS.id), { exact: true }).waitFor();
    const isUnlistedOff = await findCard(devaim, unlisted.name).getByText(off('anthropic/claude-old'), { exact: true }).isVisible();

    await openSettingsSection(devaim, devaim.t('settings.providers.title'));
    await devaim.page.getByRole('switch', { name: 'Use Claude API' }).click();
    await openScheduledTasks(devaim);
    await findCard(devaim, unlisted.name)
      .getByText('anthropic/claude-old is not available. Pick another model.', { exact: true })
      .waitFor();

    assert.deepEqual(
      { isUnlistedOff, lines: await listParagraphs(findCard(devaim, turnedOff.name)) },
      { isUnlistedOff: true, lines: ['Every Monday at 12:00', `Runs in the repository · ${OPUS.id}`] },
    );
  });

  it('keeps the focus on the button used, through each change of the tasks', async () => {
    const task = generateScheduledTask({ name: 'Weekly digest', isEnabled: false });
    const other = generateScheduledTask({ name: 'Other task', isEnabled: false });
    const devaim = await launchWithTasks([task, other]);
    await openScheduledTasks(devaim);
    const press = async (label: string) => {
      await findButton(devaim, task.name, label).focus();
      await devaim.page.keyboard.press('Enter');
    };

    await press('Resume');
    await findButton(devaim, task.name, 'Pause').waitFor();
    const afterResume = await isFocused(findButton(devaim, task.name, 'Pause'));
    await press('Run now');
    await findCard(devaim, task.name).getByText('Succeeded', { exact: true }).waitFor();
    const afterRun = await isFocused(findButton(devaim, task.name, 'Run now'));
    await press('Edit');
    await devaim.page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
    await devaim.page.getByRole('dialog').waitFor({ state: 'detached' });
    const afterSave = await isFocused(findButton(devaim, task.name, 'Edit'));
    await findButton(devaim, other.name, 'Edit').focus();
    await sendTaskUpdate(devaim, { ...task, name: 'Renamed' });
    await findCard(devaim, 'Renamed').waitFor();

    assert.deepEqual(
      { afterResume, afterRun, afterSave, afterOtherUpdate: await isFocused(findButton(devaim, other.name, 'Edit')) },
      { afterResume: true, afterRun: true, afterSave: true, afterOtherUpdate: true },
    );
  });

  it('gives the focus to the next task once one is deleted, then to the last one, then to New task', async () => {
    const tasks = ['First', 'Second', 'Third'].map((name) => generateScheduledTask({ name, isEnabled: false }));
    const devaim = await launchWithTasks(tasks);
    await openScheduledTasks(devaim);
    const deleteTask = async (name: string) => {
      await answerNextConfirmation(devaim.app, true);
      await findButton(devaim, name, 'Delete').click();
      await findCard(devaim, name).waitFor({ state: 'detached' });
    };

    await deleteTask('Second');
    const isThirdFocused = await waitForFocus(findButton(devaim, 'Third', 'Delete'));
    await deleteTask('Third');
    const isFirstFocused = await waitForFocus(findButton(devaim, 'First', 'Delete'));
    await deleteTask('First');

    const isNewTaskFocused = await waitForFocus(devaim.page.getByRole('main').getByRole('button', { name: 'New task', exact: true }));
    assert.deepEqual(
      { isThirdFocused, isFirstFocused, isNewTaskFocused },
      { isThirdFocused: true, isFirstFocused: true, isNewTaskFocused: true },
    );
  });

  it('creates one task for a double click, and stays open until it knows that it is created', async () => {
    const devaim = await launchWithTasks([]);
    await openScheduledTasks(devaim);
    const release = await holdMainProcessCalls(devaim.app, 'createTask');
    const dialog = await openNewTask(devaim);
    await dialog.getByLabel('Name').fill('Monday release');
    await dialog.getByLabel('Prompt').fill('List the feature flags.');

    await dialog.getByRole('button', { name: 'Create task' }).dblclick();
    await devaim.page.keyboard.press('Escape');
    const isOpenWhileCreating = await dialog.isVisible();
    await release();
    await findCard(devaim, 'Monday release').waitFor();

    assert.deepEqual(
      { isOpenWhileCreating, isOpenOnceCreated: await dialog.isVisible(), stored: readStoredTasks(devaim).map(({ name }) => name) },
      { isOpenWhileCreating: true, isOpenOnceCreated: false, stored: ['Monday release'] },
    );
  });

  it('says why it cannot read the tasks, and reads them again the next time it shows', async () => {
    const devaim = await launchWithTasks([generateScheduledTask({ name: 'Weekly digest' })]);
    await answerMainProcessCalls(devaim.app, 'listTasks', [{ error: 'EACCES: scheduled-tasks.json' }]);

    await showScheduledTasks(devaim);
    const alert = devaim.page.getByRole('main').getByRole('alert').filter({ visible: true });
    await alert.waitFor();
    const failed = { alert: await alert.textContent(), isSaidEmpty: await devaim.page.getByText(/^No scheduled task yet\./).isVisible() };
    await showScheduledTasks(devaim);
    await findCard(devaim, 'Weekly digest').waitFor();

    assert.deepEqual(
      { failed, alertsLeft: await alert.count() },
      { failed: { alert: 'EACCES: scheduled-tasks.json', isSaidEmpty: false }, alertsLeft: 0 },
    );
  });

  it('scrolls to why a change failed, and to the log that the user opens, in a list longer than the window', async () => {
    const tasks = Array.from({ length: 12 }, (_, index) => generateScheduledTask({ name: `Task ${index + 1}`, isEnabled: false }));
    const devaim = await launchWithTasks(tasks);
    await openScheduledTasks(devaim);
    await findButton(devaim, 'Task 1', 'Run now').click();
    await findLog(devaim).waitFor({ state: 'attached' });
    const isLogInViewAtRunEnd = await isInView(findLog(devaim));

    await findButton(devaim, 'Task 1', 'Log').click();
    const isLogInViewOnceAsked = await waitForView(findLog(devaim));
    await answerMainProcessCalls(devaim.app, 'updateTask', [{ error: 'EACCES: scheduled-tasks.json' }]);
    await findButton(devaim, 'Task 12', 'Resume').click();
    const alert = devaim.page.getByRole('main').getByRole('alert').filter({ hasText: 'EACCES: scheduled-tasks.json' });
    await alert.waitFor();

    assert.deepEqual(
      { isLogInViewAtRunEnd, isLogInViewOnceAsked, isErrorInView: await waitForView(alert) },
      { isLogInViewAtRunEnd: false, isLogInViewOnceAsked: true, isErrorInView: true },
    );
  });

  it('says why it cannot read a log, in its place', async () => {
    const devaim = await launchWithTasks([generateScheduledTask({ name: 'Weekly digest', isEnabled: false })]);
    await openScheduledTasks(devaim);
    await findButton(devaim, 'Weekly digest', 'Run now').click();
    await findLog(devaim).waitFor();
    await answerMainProcessCalls(devaim.app, 'readTaskLog', [{ error: 'EACCES: run.log' }]);

    await findButton(devaim, 'Weekly digest', 'Log').click();
    const alert = devaim.page.getByRole('main').getByRole('alert').filter({ visible: true });
    await alert.waitFor();

    assert.deepEqual(
      { alert: await alert.textContent(), isLogShown: await findLog(devaim).isVisible() },
      { alert: 'EACCES: run.log', isLogShown: false },
    );
  });

  it('keeps a log closed until the user asks for it, or for another run', async () => {
    const devaim = await launchWithTasks([generateScheduledTask({ name: 'Weekly digest', isEnabled: false })]);
    await openScheduledTasks(devaim);
    await findButton(devaim, 'Weekly digest', 'Run now').click();
    await findLog(devaim).waitFor();

    await devaim.page.getByRole('main').getByRole('button', { name: 'Close', exact: true }).click();
    const isLogButtonFocused = await waitForFocus(findButton(devaim, 'Weekly digest', 'Log'));
    await findButton(devaim, 'Weekly digest', 'Resume').click();
    await findButton(devaim, 'Weekly digest', 'Pause').waitFor();
    // Leaves the log the time to open by itself, which it must not do.
    await findButton(devaim, 'Weekly digest', 'Pause').click();
    await findButton(devaim, 'Weekly digest', 'Resume').waitFor();
    const isShownAfterChanges = await findLog(devaim).isVisible();
    await findButton(devaim, 'Weekly digest', 'Run now').click();
    await findLog(devaim).waitFor();

    assert.deepEqual({ isLogButtonFocused, isShownAfterChanges }, { isLogButtonFocused: true, isShownAfterChanges: false });
  });

  it('opens the log of a run that fails before it starts, with the reason', async () => {
    const devaim = await launchWithTasks([
      generateScheduledTask({ name: 'Weekly digest', model: 'anthropic/claude-old', isEnabled: false }),
    ]);
    await openScheduledTasks(devaim);

    await findButton(devaim, 'Weekly digest', 'Run now').click();
    await findLog(devaim).waitFor();

    assert.equal(
      (await findLog(devaim).textContent())?.trim(),
      'devaim did not run this task: anthropic/claude-old is not available. Pick another model in the task.',
    );
  });

  it('follows in an open log the run that starts, while it writes', async () => {
    const task = generateScheduledTask({ name: 'Weekly digest', isEnabled: false });
    const devaim = await launchWithTasks([task], { environment: { DEVAIM_FAKE_OPENCODE_RUN_HANGS: '1' } });
    const logPath = path.join(devaim.rootPath, 'user-data', 'earlier-run.log');
    fs.writeFileSync(logPath, 'The run of yesterday\n');
    const startedAt = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const lastRun = { status: 'succeeded' as const, startedAt, finishedAt: startedAt, exitCode: 0, logPath };
    fs.writeFileSync(path.join(devaim.rootPath, 'user-data', 'scheduled-tasks.json'), JSON.stringify([{ ...task, lastRun }]));
    await openScheduledTasks(devaim);
    await findButton(devaim, task.name, 'Log').click();
    await findLog(devaim).getByText('The run of yesterday').waitFor();

    await findButton(devaim, task.name, 'Run now').click();
    await findLog(devaim).getByText(RUN_OUTPUT).waitFor();

    assert.deepEqual(
      { isRunning: /^Running\b/.test(await readFact(findCard(devaim, task.name), 'Last run')), log: await findLog(devaim).textContent() },
      { isRunning: true, log: `${RUN_OUTPUT}: --standalone\n` },
    );
  });

  it('keeps the text that the user selected in a log while the run writes more', async () => {
    const task = generateScheduledTask({ name: 'Weekly digest', isEnabled: false });
    const devaim = await launchWithTasks([task], { environment: { DEVAIM_FAKE_OPENCODE_RUN_HANGS: '1' } });
    await startRun(devaim, task);
    await findButton(devaim, task.name, 'Log').click();
    await findLog(devaim).getByText(RUN_OUTPUT).waitFor();
    await findLog(devaim).evaluate((log, word) => {
      const line = [...log.childNodes].find(({ nodeValue }) => nodeValue?.startsWith(word));
      if (line) window.getSelection()?.setBaseAndExtent(line, 0, line, word.length);
    }, 'OpenCode');
    const selectedBefore = await readSelection(devaim);

    const logPath = readStoredTasks(devaim)[0]?.lastRun?.logPath;
    assert.ok(logPath);
    fs.appendFileSync(logPath, 'Another line\n');
    await findLog(devaim).getByText('Another line').waitFor();

    assert.deepEqual(
      { selectedBefore, selectedAfter: await readSelection(devaim) },
      { selectedBefore: 'OpenCode', selectedAfter: 'OpenCode' },
    );
  });

  itParam(
    'refuses a task whose ${value.field} holds only spaces, and says so in the dialog',
    [
      { field: 'name', name: '   ', prompt: 'List the feature flags.', message: 'Give the task a name.' },
      { field: 'prompt', name: 'Monday release', prompt: ' \n ', message: 'Write the prompt of the task.' },
    ],
    async ({ name, prompt, message }) => {
      const devaim = await launchWithTasks([]);
      await openScheduledTasks(devaim);
      const dialog = await openNewTask(devaim);

      await dialog.getByLabel('Name').fill(name);
      await dialog.getByLabel('Prompt').fill(prompt);
      await dialog.getByRole('button', { name: 'Create task' }).click();
      const alert = dialog.getByRole('alert').filter({ visible: true });
      await alert.waitFor();

      assert.deepEqual({ alert: await alert.textContent(), stored: readStoredTasks(devaim) }, { alert: message, stored: [] });
    },
  );

  it('creates a weekly task even after the user typed part of a date', async () => {
    const devaim = await launchWithTasks([]);
    await openScheduledTasks(devaim);
    const dialog = await openNewTask(devaim);
    await dialog.getByLabel('Name').fill('Monday release');
    await dialog.getByLabel('Prompt').fill('List the feature flags.');
    await dialog.getByLabel('Once').check();
    await dialog.getByLabel('Date', { exact: true }).focus();
    await devaim.page.keyboard.type('12');

    await dialog.getByLabel('Every week').check();
    await dialog.getByRole('button', { name: 'Create task' }).click();
    await findCard(devaim, 'Monday release').waitFor();

    assert.deepEqual(readStoredTasks(devaim)[0]?.schedule, { kind: 'weekly', days: [1], time: '12:00' });
  });

  it('refuses a date in the past, but not the date that a task already has', async () => {
    const task = generateScheduledTask({ name: 'Old digest', schedule: { kind: 'once', at: '2026-01-05T10:00' }, isEnabled: false });
    const devaim = await launchWithTasks([task]);
    await openScheduledTasks(devaim);
    const dialog = await openTask(devaim, task.name);

    await dialog.getByLabel('Name').fill('Renamed');
    await dialog.getByLabel('Date', { exact: true }).fill('2026-01-06T10:00');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    const alert = dialog.getByRole('alert').filter({ visible: true });
    await alert.waitFor();
    const refusal = await alert.textContent();
    await dialog.getByLabel('Date', { exact: true }).fill('2026-01-05T10:00');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await findCard(devaim, 'Renamed').waitFor();

    assert.deepEqual(
      { refusal, stored: readStoredTasks(devaim).map(pickFields) },
      { refusal: 'Pick a date and time in the future.', stored: [{ ...pickFields(task), name: 'Renamed' }] },
    );
  });

  itParam(
    'gives a new date to a task whose date has passed: ${value.task} is then ${value.state}',
    [
      { task: 'one that devaim paused on its date', lastScheduledFor: '2026-01-05T10:00', state: 'active' },
      { task: 'one that the user paused before it', lastScheduledFor: '2026-01-02T09:00', state: 'paused' },
    ],
    async ({ lastScheduledFor, state }) => {
      const task = generateScheduledTask({
        name: 'Old digest',
        schedule: { kind: 'once', at: '2026-01-05T10:00' },
        isEnabled: false,
        lastScheduledFor: new Date(lastScheduledFor).toISOString(),
      });
      const devaim = await launchWithTasks([task]);
      await openScheduledTasks(devaim);
      const dialog = await openTask(devaim, task.name);

      await dialog.getByLabel('Date', { exact: true }).fill('2099-12-24T10:15');
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await dialog.waitFor({ state: 'detached' });

      assert.match(await readFact(findCard(devaim, task.name), 'Next run'), state === 'active' ? /^Thu 24 Dec, 10:15 \(/ : /^None$/);
    },
  );

  it('keeps a task in its deleted project when the user changes something else', async () => {
    const task = generateScheduledTask({ name: 'Weekly digest', projectId: 'deleted-project', isEnabled: false });
    const devaim = await launchWithTasks([task]);
    await openScheduledTasks(devaim);

    const dialog = await openTask(devaim, task.name);
    const { runIn } = await readDialog(dialog);
    await dialog.getByLabel('Name').fill('Digest');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await findCard(devaim, 'Digest').waitFor();

    assert.deepEqual(
      { runIn, stored: readStoredTasks(devaim).map(pickFields) },
      { runIn: 'A deleted project', stored: [{ ...pickFields(task), name: 'Digest' }] },
    );
  });

  it('says where a task runs when its project was deleted', async () => {
    const task = generateScheduledTask({ name: 'Weekly digest', projectId: 'deleted-project', isEnabled: false });
    const devaim = await launchWithTasks([task]);

    await openScheduledTasks(devaim);

    assert.equal((await listParagraphs(findCard(devaim, task.name)))[1], 'Runs in a deleted project');
  });
});

async function launchWithTasks(
  tasks: ScheduledTask[],
  { userDataFiles, ...options }: Parameters<typeof launchDevaim>[0] = {},
): Promise<DevaimSession> {
  const devaim = await launchDevaim({ ...options, userDataFiles: { 'scheduled-tasks.json': tasks, ...userDataFiles } });
  after(() => devaim.close());
  return devaim;
}

async function startRun(devaim: DevaimSession, task: ScheduledTask): Promise<void> {
  await openScheduledTasks(devaim);
  await findButton(devaim, task.name, 'Run now').click();
  await devaim.page.waitForFunction(
    async ([id, output]) => ((await (window as unknown as { devaim: InvokeApi }).devaim.readTaskLog(id)) ?? '').includes(output),
    [task.id, RUN_OUTPUT] as const,
    { polling: LOG_POLL_MS },
  );
}

function killSurvivors(processIds: number[]): void {
  for (const processId of processIds.filter(isProcessAlive)) process.kill(processId, 'SIGKILL');
}

async function showScheduledTasks({ page }: DevaimSession): Promise<void> {
  await page.getByRole('complementary').getByRole('button', { name: 'Scheduled tasks', exact: true }).click();
}

async function openScheduledTasks(devaim: DevaimSession): Promise<void> {
  await showScheduledTasks(devaim);
  const { page } = devaim;
  await page
    .getByRole('main')
    .getByRole('article')
    .or(page.getByText(/^No scheduled task yet\./))
    .first()
    .waitFor();
}

function findCard({ page }: DevaimSession, name: string): Locator {
  return page
    .getByRole('main')
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: new RegExp(`^${name}( ?Paused)?$`), level: 3 }) });
}

function findButton(devaim: DevaimSession, taskName: string, label: string): Locator {
  return findCard(devaim, taskName).getByRole('button', { name: label, exact: true });
}

function findLog({ page }: DevaimSession): Locator {
  return page.getByLabel('Run log', { exact: true });
}

async function openNewTask({ page }: DevaimSession): Promise<Locator> {
  await page.getByRole('main').getByRole('button', { name: 'New task', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New scheduled task', exact: true });
  await dialog.waitFor();
  return dialog;
}

async function openTask(devaim: DevaimSession, name: string): Promise<Locator> {
  await findButton(devaim, name, 'Edit').click();
  const dialog = devaim.page.getByRole('dialog', { name: 'Edit the scheduled task', exact: true });
  await dialog.waitFor();
  return dialog;
}

async function chooseModel(dialog: Locator, name: string): Promise<void> {
  await dialog.getByRole('option', { name }).waitFor({ state: 'attached' });
  await dialog.getByRole('combobox', { name: 'Model' }).selectOption({ label: name });
}

async function readDialog(dialog: Locator): Promise<Record<string, unknown>> {
  const readChoice = (label: string) =>
    dialog.getByRole('combobox', { name: label }).evaluate((select) => (select as HTMLSelectElement).selectedOptions[0]?.textContent);
  return {
    name: await dialog.getByLabel('Name').inputValue(),
    prompt: await dialog.getByLabel('Prompt').inputValue(),
    runIn: await readChoice('Run in'),
    checked: await dialog
      .getByRole('radio', { checked: true })
      .or(dialog.getByRole('checkbox', { checked: true }))
      .evaluateAll((controls) => controls.map((control) => (control as HTMLInputElement).labels?.[0]?.textContent?.trim())),
    time: await dialog.getByLabel('At', { exact: true }).inputValue(),
    model: await readChoice('Model'),
    effort: await readChoice('Effort'),
  };
}

// The lines under the name of a task: its schedule, where it runs and with what, then the warning about its model.
async function listParagraphs(card: Locator): Promise<string[]> {
  return card.getByRole('paragraph').allTextContents();
}

async function listNames({ page }: DevaimSession): Promise<string[]> {
  const headings = page.getByRole('main').getByRole('article').getByRole('heading', { level: 3 });
  return (await headings.allTextContents()).map((heading) => heading.replace(/Paused$/, ''));
}

// ARIA does not let a definition be named: it belongs to the term right before it in the description list.
async function readFact(card: Locator, name: 'Next run' | 'Last run'): Promise<string> {
  const term = card.getByRole('term').filter({ hasText: new RegExp(`^${name}$`) });
  return (await term.evaluate((element) => element.nextElementSibling?.textContent)) ?? '';
}

// Sends the update of a task to the window, as the main process does.
async function sendTaskUpdate(devaim: DevaimSession, task: ScheduledTask): Promise<void> {
  await devaim.app.evaluate(
    ({ BrowserWindow }, payload) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send('taskUpdated', payload);
    },
    { ...task, nextRunAt: null },
  );
}

function isFocused(element: Locator): Promise<boolean> {
  return element.evaluate((node) => node === document.activeElement);
}

function isInView(element: Locator): Promise<boolean> {
  return element.evaluate((node) => {
    const { top, bottom } = node.getBoundingClientRect();
    return top >= 0 && bottom <= window.innerHeight;
  });
}

async function waitForView(element: Locator): Promise<boolean> {
  await waitUntil(() => isInView(element), 2_000);
  return isInView(element);
}

function readSelection({ page }: DevaimSession): Promise<string | undefined> {
  return page.evaluate(() => window.getSelection()?.toString());
}

function readStoredTasks({ rootPath }: DevaimSession): ScheduledTask[] {
  return JSON.parse(fs.readFileSync(path.join(rootPath, 'user-data', 'scheduled-tasks.json'), 'utf8')) as ScheduledTask[];
}

// What the dialog of a task holds, with whether the task is active.
function pickFields(task: ScheduledTask | undefined) {
  if (!task) return null;
  const { name, prompt, projectId, schedule, model, variant, isAutoApproved, isEnabled } = task;
  return { name, prompt, projectId, schedule, model, variant, isAutoApproved, isEnabled };
}
