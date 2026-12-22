import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { type AppNotification, NOTIFICATION_KINDS, NOTIFICATION_LIMIT, type NotificationKind } from '#shared/contract';
import { type MessageKey, text } from '#shared/i18n/text.ts';
import { generateNotification } from '#test-support/generators/notification.ts';
import { itParam } from '#test-support/it-param.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';
import { openSettingsSection } from './support/settings-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const BUG_ISSUE = { number: 101, title: 'CSV invite ignores the new users limit' };
const TWO_DAYS_AGO = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
// Two unread notifications, the second of a project deleted since, and one already read.
const TASK_DONE = generateNotification({
  title: text('notifications.taskDone.title'),
  body: text('notifications.taskDone.body', { name: 'Monday release' }),
  target: { kind: 'scheduled-tasks', taskId: 'monday-release' },
  createdAt: TWO_DAYS_AGO,
});
const SETUP_FAILED = generateNotification({
  kind: 'error',
  title: text('notifications.setupFailed.title'),
  body: text('notifications.setupFailed.body', { title: 'Old project' }),
  target: { kind: 'project', projectId: 'deleted-project' },
  createdAt: TWO_DAYS_AGO,
});
const RELEASE_OUT = generateNotification({
  kind: 'update-available',
  title: text('notifications.updateAvailable.title', { version: '9.9.9' }),
  body: text('notifications.updateAvailable.body'),
  target: { kind: 'settings', sectionId: 'about' },
  createdAt: TWO_DAYS_AGO,
  isRead: true,
});
const EARLIER_NOTIFICATIONS = [TASK_DONE, SETUP_FAILED, RELEASE_OUT];
const KIND_LABELS: Record<NotificationKind, MessageKey> = {
  'scheduled-task': 'settings.notifications.scheduledTasks',
  'investigation-done': 'settings.notifications.investigationDone',
  'agent-done': 'settings.notifications.agentDone',
  error: 'settings.notifications.errors',
  'update-available': 'settings.notifications.updateAvailable',
};

describe('notifications', () => {
  it('lists the investigation that the agent marked as done, and opens its project', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createBugProject(devaim);
    await leaveProject(devaim);

    markInvestigationDone(devaim);

    await devaim.page.getByRole('button', { name: 'Notifications (unread: 1)' }).click();
    await devaim.page.getByRole('button', { name: /^Unread: Investigation done/ }).click();
    await devaim.page.getByRole('tab', { name: 'Dashboard' }).waitFor();
  });

  it('opens the project of a notification of the system that the user clicks', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createBugProject(devaim);
    await leaveProject(devaim);
    const dashboardTab = devaim.page.getByRole('tab', { name: 'Dashboard' });
    const isShownBefore = await dashboardTab.isVisible();
    markInvestigationDone(devaim);
    await findBell(devaim, 1).waitFor();

    await clickLastSystemNotification(devaim);
    await dashboardTab.waitFor();

    assert.equal(isShownBefore, false);
  });

  it('stays where it is when the project of the notification of the system was deleted since', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, devaim.t('settings.appearance.title'));

    // The window receives both in this order: once the bell counts the second one, the shell answered the first one.
    await sendToWindow(devaim, 'notificationOpened', SETUP_FAILED);
    await sendToWindow(devaim, 'notificationAdded', TASK_DONE);
    await findBell(devaim, 1).waitFor();

    assert.deepEqual(
      {
        isSettingsShown: await devaim.page.getByRole('heading', { name: devaim.t('settings.appearance.title'), level: 2 }).isVisible(),
        selection: await devaim.page.evaluate(() => localStorage.getItem('selection')),
      },
      { isSettingsShown: true, selection: 'settings' },
    );
  });

  it('lists the notifications of the earlier sessions, and marks them as read once the list closes', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'notifications.json': EARLIER_NOTIFICATIONS } });
    after(() => devaim.close());

    await findBell(devaim, 2).click();
    const unread = await listItemLines(devaim);
    const storedWhileOpen = readStoredReadStates(devaim);
    await devaim.page.keyboard.press('Escape');
    await findBell(devaim, 0).click();
    const read = await listItemLines(devaim);

    const taskDone = ['Scheduled task done', 'Monday release ran successfully.', '2 days ago'];
    const setupFailed = [
      'Setup failed',
      'The setup of "Old project" failed. Read the Setup tab, then retry.',
      'Project deleted',
      '2 days ago',
    ];
    const releaseOut = ['devaim 9.9.9 is out', 'See what changed and install it in Settings → About.', '2 days ago'];
    assert.deepEqual(
      { unread, storedWhileOpen, read, stored: readStoredReadStates(devaim) },
      {
        unread: [['Unread:', ...taskDone], ['Unread:', ...setupFailed], releaseOut],
        storedWhileOpen: [false, false, true],
        read: [taskDone, setupFailed, releaseOut],
        stored: [true, true, true],
      },
    );
  });

  itParam(
    'opens ${value.opened} from its notification',
    [
      { opened: 'the scheduled tasks', notification: TASK_DONE, heading: 'common.scheduledTasks' },
      { opened: 'Settings → About', notification: RELEASE_OUT, heading: 'settings.about.title' },
    ] as const,
    async ({ notification, heading }) => {
      const devaim = await launchDevaim({ userDataFiles: { 'notifications.json': [notification] } });
      after(() => devaim.close());
      await findBell(devaim, notification.isRead ? 0 : 1).click();

      await findItems(devaim).click();
      await devaim.page
        .getByRole('main')
        .getByRole('heading', { name: devaim.t(heading), exact: true })
        .waitFor();

      assert.deepEqual(
        { isOpen: await findPanel(devaim).isVisible(), isBellFocused: await waitForFocus(findBell(devaim, 0)) },
        { isOpen: false, isBellFocused: true },
      );
    },
  );

  it('opens nothing from the notification of a deleted project, and stays open', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'notifications.json': EARLIER_NOTIFICATIONS } });
    after(() => devaim.close());
    await findBell(devaim, 2).click();
    const deletedProject = findItems(devaim).filter({ hasText: devaim.t('notifications.center.projectDeleted') });

    // Playwright does not click a button that says it is unavailable, as a user can.
    await deletedProject.click({ force: true });
    const isFocused = await waitForFocus(deletedProject);

    assert.deepEqual(
      { isFocused, isAvailable: await deletedProject.isEnabled(), isOpen: await findPanel(devaim).isVisible() },
      { isFocused: true, isAvailable: false, isOpen: true },
    );
  });

  it('gives the keyboard the latest notification, then the bell again on Escape, and closes once Tab leaves the list', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'notifications.json': EARLIER_NOTIFICATIONS } });
    after(() => devaim.close());
    const { keyboard } = devaim.page;

    await findBell(devaim, 2).press('Enter');
    const isLatestFocused = await waitForFocus(findItems(devaim).first());
    await keyboard.press('Shift+Tab');
    const isClearFocused = await waitForFocus(findClearButton(devaim));
    await keyboard.press('Escape');
    const isBellFocused = await waitForFocus(findBell(devaim, 0));
    const isOpenAfterEscape = await findPanel(devaim).isVisible();
    await keyboard.press('Enter');
    await waitForFocus(findItems(devaim).first());
    for (const _ of EARLIER_NOTIFICATIONS) await keyboard.press('Tab');
    await findPanel(devaim).waitFor({ state: 'hidden' });

    assert.deepEqual(
      { isLatestFocused, isClearFocused, isBellFocused, isOpenAfterEscape, isBellFocusedAfterTab: await isFocused(findBell(devaim, 0)) },
      { isLatestFocused: true, isClearFocused: true, isBellFocused: true, isOpenAfterEscape: false, isBellFocusedAfterTab: false },
    );
  });

  it('closes on a second click on the bell, and on a click outside the list', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'notifications.json': EARLIER_NOTIFICATIONS } });
    after(() => devaim.close());

    await findBell(devaim, 2).click();
    await findPanel(devaim).waitFor();
    await findBell(devaim, 2).click();
    await findPanel(devaim).waitFor({ state: 'hidden' });
    await findBell(devaim, 0).click();
    await findPanel(devaim).waitFor();
    await devaim.page.getByRole('main').click({ position: { x: 500, y: 700 } });
    await findPanel(devaim).waitFor({ state: 'hidden' });

    assert.deepEqual(readStoredReadStates(devaim), [true, true, true]);
  });

  it('empties the list with Clear, and gives the focus back to the bell', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'notifications.json': EARLIER_NOTIFICATIONS } });
    after(() => devaim.close());
    await findBell(devaim, 2).click();

    await findClearButton(devaim).click();
    await findPanel(devaim).waitFor({ state: 'hidden' });
    const isBellFocused = await waitForFocus(findBell(devaim, 0));
    await findBell(devaim, 0).click();
    await findPanel(devaim).getByText(devaim.t('notifications.center.empty')).waitFor();

    assert.deepEqual(
      { isBellFocused, items: await findItems(devaim).count(), stored: readStoredReadStates(devaim) },
      { isBellFocused: true, items: 0, stored: [] },
    );
  });

  it('gives the focus to the list when there is no notification, and Escape closes it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());

    await findBell(devaim, 0).press('Enter');
    const isListFocused = await waitForFocus(findPanel(devaim));
    await devaim.page.keyboard.press('Escape');
    await findPanel(devaim).waitFor({ state: 'hidden' });

    assert.deepEqual(
      { isListFocused, isBellFocused: await waitForFocus(findBell(devaim, 0)) },
      { isListFocused: true, isBellFocused: true },
    );
  });

  it('keeps the list open when a notification arrives, which shows first and unread, and leaves the focus where it is', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'notifications.json': EARLIER_NOTIFICATIONS } });
    after(() => devaim.close());
    await createBugProject(devaim);
    await leaveProject(devaim);
    await findBell(devaim, 2).click();
    const focusedItem = findItems(devaim).filter({ hasText: 'Monday release ran successfully.' });
    await waitForFocus(focusedItem);

    markInvestigationDone(devaim);
    await findBell(devaim, 3).waitFor();

    assert.deepEqual(
      {
        titles: (await listItemLines(devaim)).map(([firstLine, secondLine]) =>
          firstLine === 'Unread:' ? `Unread: ${secondLine}` : firstLine,
        ),
        isFocusKept: await isFocused(focusedItem),
        stored: readStoredReadStates(devaim),
      },
      {
        titles: ['Unread: Investigation done', 'Unread: Scheduled task done', 'Unread: Setup failed', 'devaim 9.9.9 is out'],
        isFocusKept: true,
        stored: [false, false, false, true],
      },
    );
  });

  it('keeps the list open when the notification that arrives drops the oldest one, which has the focus', async () => {
    const notifications = Array.from({ length: NOTIFICATION_LIMIT }, () => generateNotification({ isRead: true }));
    const devaim = await launchDevaim({ userDataFiles: { 'notifications.json': notifications } });
    after(() => devaim.close());
    await createBugProject(devaim);
    await leaveProject(devaim);
    await findBell(devaim, 0).click();
    await findItems(devaim).last().focus();

    markInvestigationDone(devaim);
    await findBell(devaim, 1).waitFor();

    assert.deepEqual(
      { isListFocused: await waitForFocus(findPanel(devaim)), items: await findItems(devaim).count() },
      { isListFocused: true, items: NOTIFICATION_LIMIT },
    );
  });

  it('stays open on a click on its title', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'notifications.json': EARLIER_NOTIFICATIONS } });
    after(() => devaim.close());
    await findBell(devaim, 2).click();

    await findPanel(devaim)
      .getByRole('heading', { name: devaim.t('common.notifications') })
      .click();
    const isListFocused = await waitForFocus(findPanel(devaim));

    assert.deepEqual({ isListFocused, stored: readStoredReadStates(devaim) }, { isListFocused: true, stored: [false, false, true] });
  });

  it('tells why Clear failed, and keeps the notifications', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'notifications.json': EARLIER_NOTIFICATIONS } });
    after(() => devaim.close());
    const userDataPath = path.join(devaim.rootPath, 'user-data');
    await findBell(devaim, 2).click();

    fs.chmodSync(userDataPath, 0o555);
    try {
      await findClearButton(devaim).click();
      await findPanel(devaim).getByRole('alert').filter({ hasText: 'EACCES' }).waitFor();
    } finally {
      fs.chmodSync(userDataPath, 0o755);
    }

    assert.equal(await findItems(devaim).count(), EARLIER_NOTIFICATIONS.length);
  });

  it('shows switched off in Settings → Notifications the kinds the settings mute, saves each switch the user turns, and shows it when the section opens again', async () => {
    const devaim = await launchDevaim({ settings: { mutedNotificationKinds: ['error'] } });
    after(() => devaim.close());

    await openSettingsSection(devaim, devaim.t('common.notifications'));
    const shown = await readNotificationSwitches(devaim);
    await findNotificationSwitch(devaim, 'investigation-done').click();
    await waitUntil(() => readStoredMutedKinds(devaim).includes('investigation-done'));
    const storedAfterMute = readStoredMutedKinds(devaim);
    await openSettingsSection(devaim, devaim.t('settings.appearance.title'));
    await openSettingsSection(devaim, devaim.t('common.notifications'));
    const shownAgain = await readNotificationSwitches(devaim);
    await findNotificationSwitch(devaim, 'error').click();
    await waitUntil(() => !readStoredMutedKinds(devaim).includes('error'));

    assert.deepEqual(
      { shown, storedAfterMute, shownAgain, storedAfterUnmute: readStoredMutedKinds(devaim) },
      {
        shown: { 'scheduled-task': true, 'investigation-done': true, 'agent-done': true, error: false, 'update-available': true },
        storedAfterMute: ['error', 'investigation-done'],
        shownAgain: { 'scheduled-task': true, 'investigation-done': false, 'agent-done': true, error: false, 'update-available': true },
        storedAfterUnmute: ['investigation-done'],
      },
    );
  });
});

function findNotificationSwitch(devaim: DevaimSession, kind: NotificationKind) {
  return devaim.page.getByRole('switch', { name: devaim.t(KIND_LABELS[kind]), exact: true });
}

async function readNotificationSwitches(devaim: DevaimSession): Promise<Record<string, boolean>> {
  return Object.fromEntries(
    await Promise.all(NOTIFICATION_KINDS.map(async (kind) => [kind, await findNotificationSwitch(devaim, kind).isChecked()])),
  );
}

function readStoredMutedKinds(devaim: DevaimSession): string[] {
  const settings = JSON.parse(fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'settings.json'), 'utf8')) as {
    mutedNotificationKinds?: string[];
  };
  return settings.mutedNotificationKinds ?? [];
}

async function createBugProject(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
}

// Writes the status as the agent does.
function markInvestigationDone(devaim: DevaimSession): void {
  const { worktreePath } = devaim.fetchProject(BUG_ISSUE.number);
  fs.writeFileSync(path.join(worktreePath, '.devaim', 'investigation-status.json'), JSON.stringify({ status: 'done', confidence: 85 }));
}

async function clickLastSystemNotification(devaim: DevaimSession): Promise<void> {
  await devaim.app.evaluate(() => {
    const { shownNotifications } = globalThis as unknown as { shownNotifications: Electron.Notification[] };
    shownNotifications.at(-1)?.emit('click');
  });
}

// Sends an event of the main process to the window, as the main process does.
async function sendToWindow(
  devaim: DevaimSession,
  event: 'notificationAdded' | 'notificationOpened',
  notification: AppNotification,
): Promise<void> {
  await devaim.app.evaluate(
    ({ BrowserWindow }, { channel, payload }) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send(channel, payload);
    },
    { channel: event, payload: notification },
  );
}

// The bell of the sidebar, whose name tells how many notifications are unread.
function findBell(devaim: DevaimSession, unreadCount: number): Locator {
  const name = unreadCount > 0 ? devaim.t('notifications.center.unreadLabel', { count: unreadCount }) : devaim.t('common.notifications');
  return devaim.page.getByRole('complementary').getByRole('button', { name, exact: true });
}

function findPanel(devaim: DevaimSession): Locator {
  return devaim.page.getByRole('dialog', { name: devaim.t('common.notifications'), exact: true });
}

function findItems(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('listitem').getByRole('button');
}

function findClearButton(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('button', { name: devaim.t('notifications.center.clear'), exact: true });
}

// The lines of each notification, as the list shows them, with the word that only a screen reader says.
async function listItemLines(devaim: DevaimSession): Promise<string[][]> {
  const items = findItems(devaim);
  await items.first().waitFor();
  return (await items.allInnerTexts()).map((lines) =>
    lines
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  );
}

function isFocused(element: Locator): Promise<boolean> {
  return element.evaluate((node) => node === document.activeElement);
}

function readStoredReadStates(devaim: DevaimSession): boolean[] {
  const notificationsPath = path.join(devaim.rootPath, 'user-data', 'notifications.json');
  return (JSON.parse(fs.readFileSync(notificationsPath, 'utf8')) as AppNotification[]).map(({ isRead }) => isRead);
}

async function leaveProject(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
}
