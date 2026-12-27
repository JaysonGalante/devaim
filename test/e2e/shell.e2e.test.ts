import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { text } from '#shared/i18n/text.ts';
import { generateNotification } from '#test-support/generators/notification.ts';
import { itParam } from '#test-support/it-param.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim, listOpenedUrls } from './support/launch-devaim.ts';
import { answerMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromTitle, findSidebarProject, startNewProject } from './support/project-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const FIRST = 'Spike on the cache layer';
const SECOND = 'Tidy the release notes';
const THIRD = 'Sort the old boards';
const DAMAGED = '{ damaged';
// The one of launchDevaim().
const WINDOW_HEIGHT = 900;
// The title of the view, then that of its first page.
const HELP_HEADINGS = ['Help', 'Getting started'];

describe('the shell of the window', () => {
  describe('first screen', () => {
    it('welcomes the user who has no project, and offers to create one', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      const { page } = devaim;

      const headings = await listHeadings(devaim);
      await page.getByRole('main').getByRole('button', { name: 'New project' }).click();
      const dialog = page.getByRole('dialog', { name: 'New project' });
      await dialog.waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });

      assert.deepEqual(
        { headings, current: await listCurrent(devaim), isFocused: await waitForFocus(page.getByRole('main').getByRole('button')) },
        { headings: ['devaim'], current: ['Overview'], isFocused: true },
      );
    });

    itParam(
      'is the one shown last: ${value.name}',
      [
        { name: 'a project', open: (devaim: DevaimSession) => findSidebarProject(devaim, FIRST).click(), heading: FIRST },
        { name: 'the scheduled tasks', open: (devaim: DevaimSession) => openView(devaim, 'Scheduled tasks'), heading: 'Scheduled tasks' },
      ],
      async ({ open, heading }) => {
        const devaim = await launchDevaim();
        after(() => devaim.close());
        await createProjects(devaim, [FIRST, SECOND]);
        await open(devaim);
        await findHeading(devaim, heading).waitFor();

        await devaim.restart();
        await findHeading(devaim, heading).waitFor();

        assert.deepEqual(await listHeadings(devaim), [heading]);
      },
    );

    it('is the Overview when the project shown last is gone', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProjects(devaim, [FIRST, SECOND]);
      await openView(devaim, 'Help');
      await devaim.page.evaluate(() => localStorage.setItem('selection', 'gone'));

      await devaim.page.reload();
      await findHeading(devaim, 'Overview').waitFor();

      assert.deepEqual(await listHeadings(devaim), ['Overview']);
    });
  });

  describe('a start that fails', () => {
    it('says which file it cannot read, until the user repairs it and tries again', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProjects(devaim, [FIRST]);
      const filePath = path.join(devaim.rootPath, 'user-data', 'projects.json');
      const projects = fs.readFileSync(filePath, 'utf8');
      fs.writeFileSync(filePath, DAMAGED);

      await devaim.restart({ findFirstScreen: (page) => page.getByRole('heading', { name: 'devaim could not start' }) });
      const { page } = devaim;
      const reason = page.getByRole('main').getByRole('alert');
      const reasons = [await reason.innerText()];
      const tryAgain = page.getByRole('button', { name: 'Try again' });
      await tryAgain.press('Enter');
      await waitUntil(async () => (await tryAgain.getAttribute('aria-disabled')) === null);
      reasons.push(await reason.innerText());
      const isFocusKept = await waitForFocus(tryAgain);
      const isFileKept = fs.readFileSync(filePath, 'utf8') === DAMAGED;
      fs.writeFileSync(filePath, projects);
      await tryAgain.press('Enter');
      await findHeading(devaim, FIRST).waitFor();

      for (const shown of reasons) assert.ok(shown.startsWith(`devaim cannot read ${filePath}: `), shown);
      assert.deepEqual(
        { count: reasons.length, isFocusKept, isFileKept, headings: await listHeadings(devaim), alerts: await listAlerts(devaim) },
        { count: 2, isFocusKept: true, isFileKept: true, headings: [FIRST], alerts: [] },
      );
    });

    it('opens the window when only the scheduled tasks cannot be read, which their screen says', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      const filePath = path.join(devaim.rootPath, 'user-data', 'scheduled-tasks.json');
      fs.writeFileSync(filePath, DAMAGED);

      await devaim.restart();
      const headings = await listHeadings(devaim);
      await openView(devaim, 'Scheduled tasks');
      const reason = devaim.page.getByRole('main').getByRole('alert').filter({ visible: true });
      await reason.waitFor();

      assert.deepEqual(headings, ['devaim']);
      assert.match(await reason.innerText(), /^devaim cannot read .*scheduled-tasks\.json: /);
    });
  });

  describe('navigation', () => {
    it('shows one screen at a time, and says in the sidebar which one', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProjects(devaim, [FIRST]);
      const shown: unknown[] = [];

      for (const open of [
        () => openView(devaim, 'Settings'),
        () => findSidebarProject(devaim, FIRST).click(),
        () => openView(devaim, 'Help'),
        () => openView(devaim, 'Scheduled tasks'),
      ]) {
        await open();
        shown.push({ headings: await listHeadings(devaim), current: await listCurrent(devaim) });
      }

      assert.deepEqual(shown, [
        { headings: ['Settings'], current: ['Settings'] },
        { headings: [FIRST], current: [FIRST] },
        { headings: HELP_HEADINGS, current: ['Help'] },
        { headings: ['Scheduled tasks'], current: ['Scheduled tasks'] },
      ]);
    });

    it('adds nothing to the history of the window, so that nothing goes back to a screen by surprise', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProjects(devaim, [FIRST]);
      await openView(devaim, 'Settings');
      await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Appearance' }).click();
      await openView(devaim, 'Help');

      const length = await devaim.page.evaluate(() => {
        window.history.back();
        return window.history.length;
      });

      assert.deepEqual({ length, headings: await listHeadings(devaim) }, { length: 1, headings: HELP_HEADINGS });
    });

    it('gives the focus to the message for the agent of a project each time that the user opens it, even when it is open', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProjects(devaim, [FIRST]);
      const terminal = findTerminal(devaim, FIRST);
      const isFocusedAtFirst = await waitForFocus(terminal);
      await devaim.page.getByRole('region', { name: FIRST }).getByRole('tab', { name: 'Git tree' }).click();

      await findSidebarProject(devaim, FIRST).click();
      const isFocusedWhileOpen = await waitForFocus(terminal);
      await openView(devaim, 'Help');
      await findSidebarProject(devaim, FIRST).click();

      assert.deepEqual(
        { isFocusedAtFirst, isFocusedWhileOpen, isFocusedOnceBack: await waitForFocus(terminal) },
        { isFocusedAtFirst: true, isFocusedWhileOpen: true, isFocusedOnceBack: true },
      );
    });

    it('opens the Overview once the open project is deleted, and stays elsewhere otherwise', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProjects(devaim, [FIRST, SECOND, THIRD]);
      await answerNextConfirmation(devaim.app, true);

      await devaim.page.getByRole('region', { name: THIRD }).getByRole('button', { name: 'Delete', exact: true }).click();
      await findHeading(devaim, 'Overview').waitFor();
      const isFocused = await waitForFocus(devaim.page.getByRole('main'));
      const headings = await listHeadings(devaim);
      await findSidebarProject(devaim, SECOND).click();
      await devaim.page.getByRole('region', { name: SECOND }).getByRole('button', { name: 'Delete', exact: true }).click();
      await openView(devaim, 'Help');
      await findSidebarProject(devaim, SECOND).waitFor({ state: 'detached' });

      assert.deepEqual(
        { isFocused, headings, afterwards: await listHeadings(devaim), stored: await readStored(devaim, 'selection') },
        { isFocused: true, headings: ['Overview'], afterwards: HELP_HEADINGS, stored: 'help' },
      );
    });

    it('gives the focus to the project that a notification opened under a dialog, once the dialog closes', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProjects(devaim, [FIRST, SECOND]);
      const release = await holdMainProcessCalls(devaim.app, 'moveProject');
      await devaim.page.getByRole('region', { name: SECOND }).getByRole('button', { name: 'Move', exact: true }).click();
      const dialog = devaim.page.getByRole('dialog');
      await dialog.getByLabel('Branch').fill('tidy-again');
      await dialog.getByRole('button', { name: 'Move project' }).click();
      await dialog.getByRole('button', { name: 'Moving…' }).waitFor();

      await sendNotificationClick(devaim, devaim.fetchProjectByTitle(FIRST).id);
      await findHeading(devaim, FIRST).waitFor();
      await answerNextConfirmation(devaim.app, false);
      await release();
      await dialog.waitFor({ state: 'detached' });

      assert.deepEqual(
        { isFocused: await waitForFocus(findTerminal(devaim, FIRST)), headings: await listHeadings(devaim) },
        { isFocused: true, headings: [FIRST] },
      );
    });
  });

  it('says in a banner what failed when no screen does, until the user dismisses it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createProjects(devaim, [FIRST]);
    await openView(devaim, 'Help');
    await answerMainProcessCalls(devaim.app, 'openExternal', [{ error: 'No browser is installed.' }]);

    await devaim.page.getByRole('main').getByRole('link').filter({ visible: true }).first().click();
    const banner = devaim.page.getByRole('alert').filter({ visible: true });
    await banner.waitFor();
    const shown = await banner.innerText();
    await findSidebarProject(devaim, FIRST).click();
    const isKept = await banner.isVisible();
    await banner.getByRole('button', { name: 'Dismiss' }).click();
    await banner.waitFor({ state: 'detached' });

    assert.match(shown, /^Something went wrong: No browser is installed\./);
    assert.deepEqual(
      { isKept, isFocused: await waitForFocus(findTerminal(devaim, FIRST)), urls: (await listOpenedUrls(devaim.app)).length },
      { isKept: true, isFocused: true, urls: 0 },
    );
  });

  it('keeps the banner over the screen, however long its reason is, and gives the focus to any screen once dismissed', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const { page } = devaim;
    await openView(devaim, 'Help');
    await answerMainProcessCalls(devaim.app, 'openExternal', [
      { error: 'No browser is installed.' },
      { error: 'This reason has no end. '.repeat(800) },
    ]);
    const link = page.getByRole('main').getByRole('link').filter({ visible: true }).first();
    const banner = page.getByRole('alert').filter({ visible: true });
    const dismiss = banner.getByRole('button', { name: 'Dismiss' });
    const measure = async () => {
      const [over, screen, sidebar, button] = await Promise.all([
        readBox(banner),
        readBox(page.getByRole('main')),
        readBox(page.getByRole('complementary')),
        readBox(dismiss),
      ]);
      return {
        isOverScreen: over.top === 0 && over.bottom === screen.top && over.left === screen.left,
        isBesideSidebar: sidebar.top === 0 && sidebar.right === over.left,
        isScreenInSight: screen.bottom - screen.top > WINDOW_HEIGHT / 2,
        isDismissInSight: button.bottom <= over.bottom,
      };
    };

    await link.click();
    await dismiss.waitFor();
    const short = await measure();
    await link.click();
    await banner.getByText('This reason has no end.').waitFor();
    const long = await measure();
    await dismiss.click();
    const isFocused = await waitForFocus(page.getByRole('main'));

    const expected = { isOverScreen: true, isBesideSidebar: true, isScreenInSight: true, isDismissInSight: true };
    assert.deepEqual({ short, long, isFocused }, { short: expected, long: expected, isFocused: true });
  });
});

async function createProjects(devaim: DevaimSession, titles: readonly string[]): Promise<void> {
  for (const title of titles) {
    await startNewProject(devaim);
    await createProjectFromTitle(devaim, { title });
    await findHeading(devaim, title).waitFor();
  }
}

async function openView({ page }: DevaimSession, name: 'Scheduled tasks' | 'Settings' | 'Help'): Promise<void> {
  await page.getByRole('complementary').getByRole('button', { name, exact: true }).click();
  await page.getByRole('heading', { level: 1, name, exact: true }).waitFor();
}

function findHeading({ page }: DevaimSession, name: string): Locator {
  return page.getByRole('heading', { level: 1, name, exact: true });
}

function findTerminal({ page }: DevaimSession, title: string): Locator {
  return page.getByRole('region', { name: title }).getByRole('tabpanel', { name: 'Agent' }).getByRole('textbox');
}

function listHeadings({ page }: DevaimSession): Promise<string[]> {
  return page.getByRole('heading', { level: 1 }).filter({ visible: true }).allInnerTexts();
}

// The projects and the views that the sidebar marks as the ones shown: an icon by its name, a project by the first line of
// its text.
function listCurrent({ page }: DevaimSession): Promise<string[]> {
  return page
    .getByRole('complementary')
    .locator('[aria-current="page"]')
    .evaluateAll((buttons) => buttons.map((button) => button.ariaLabel ?? (button as HTMLElement).innerText.split('\n')[0] ?? ''));
}

async function listAlerts({ page }: DevaimSession): Promise<string[]> {
  const alerts = await page.getByRole('alert').filter({ visible: true }).allInnerTexts();
  return alerts.filter((alert) => alert.trim() !== '');
}

async function readBox(element: Locator): Promise<{ top: number; bottom: number; left: number; right: number }> {
  const { x, y, width, height } = (await element.boundingBox()) ?? { x: -1, y: -1, width: 0, height: 0 };
  return { top: y, bottom: y + height, left: x, right: x + width };
}

function readStored({ page }: DevaimSession, key: string): Promise<string | null> {
  return page.evaluate((name) => localStorage.getItem(name), key);
}

// The user clicks a notification of the system about a project.
async function sendNotificationClick({ app }: DevaimSession, projectId: string): Promise<void> {
  const notification = generateNotification({
    title: text('notifications.investigationDone.title'),
    target: { kind: 'project', projectId },
  });
  await app.evaluate(({ BrowserWindow }, payload) => {
    BrowserWindow.getAllWindows()[0]?.webContents.send('notificationOpened', payload);
  }, notification);
}
