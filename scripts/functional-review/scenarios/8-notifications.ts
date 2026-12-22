import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from '#e2e-support/project-steps.ts';
import type { Project } from '#shared/contract';
import type { ReviewScenario } from '../review-kit.ts';

const BUG_ISSUE = { number: 101, title: 'CSV invite ignores the new users limit' };
const MAIN_SESSION_ID = 'ses_main';
const SCHEDULER_CHECK_TIMEOUT_MS = 45 * 1000;

export const scenario: ReviewScenario = {
  issue: 8,
  title: 'Notify the user when work ends or fails',
  setup: [
    'devaim starts on demo data, with the setup command `exit 1`, so every project setup fails.',
    'The agent is the test double: the review writes the `.devaim` files that the real agent and the OpenCode plugin write.',
    'The window is told it is not in front for the desktop cases. The macOS notifications are recorded instead of shown.',
  ],
  notes: [
    'The plugin itself (an error followed by an idle event, the atomic write) is covered by its integration test, not by this review.',
  ],
  launch: { settings: { setupCommand: 'exit 1' } },
  accessibility: { label: 'the notification list', open: openNotificationList, selector: '.popover' },
  cases: [
    {
      name: 'A failed setup is an error',
      steps: 'Create a bug investigation from the issue #101. Its setup fails.',
      expected: 'The bell shows 1 unread notification: **Setup failed**.',
      isIssueTest: true,
      async run({ devaim }) {
        await setWindowInFront(devaim, true);
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
        await findBell(devaim.page, 1).waitFor();
        await expectNotificationTitles(devaim, ['Setup failed']);
      },
    },
    {
      name: 'The investigation done opens its project',
      steps: 'Go to **Settings**, mark the investigation as done, open the bell and click **Investigation done**.',
      expected: 'The notification is shown as unread. A click closes the list, marks it as read and opens the project dashboard.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
        writeDevaimFile(devaim, 'investigation-status.json', { status: 'done', confidence: 85 });
        await findBell(devaim.page, 1).click();
        await capture('1-investigation-done-unread', findNotificationList(devaim));
        await devaim.page.getByRole('button', { name: /^Unread: Investigation done/ }).click();
        await devaim.page.getByRole('tab', { name: 'Dashboard' }).waitFor();
        await findBell(devaim.page, 0).waitFor();
      },
    },
    {
      name: 'Agent finished: only when devaim is not in front',
      steps: 'With devaim in front, the main agent writes an idle event. Then with devaim behind another app, it writes another one.',
      expected:
        'Nothing while devaim is in front. Behind another app: a macOS notification **Agent finished** and a new entry in the bell.',
      isIssueTest: true,
      async run({ devaim }) {
        recordMainSession(devaim);
        await setWindowInFront(devaim, true);
        writeDevaimFile(devaim, 'agent-event.json', { type: 'idle', at: new Date().toISOString(), sessionId: MAIN_SESSION_ID });
        await devaim.page.waitForTimeout(1000);
        await findBell(devaim.page, 0).waitFor();
        await setWindowInFront(devaim, false);
        writeDevaimFile(devaim, 'agent-event.json', { type: 'idle', at: new Date().toISOString(), sessionId: MAIN_SESSION_ID });
        await findBell(devaim.page, 1).waitFor();
        await expectDesktopTitles(devaim, ['Agent finished']);
      },
    },
    {
      name: 'A click on the macOS notification opens the project',
      steps: 'Open **Settings**, then click the **Agent finished** macOS notification.',
      expected: 'devaim opens the project of the notification.',
      isIssueTest: true,
      async run({ devaim }) {
        await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
        await devaim.app.evaluate(() => {
          const { shownNotifications } = globalThis as unknown as { shownNotifications: Electron.Notification[] };
          shownNotifications.at(-1)?.emit('click');
        });
        await devaim.page.getByRole('tab', { name: 'Dashboard' }).waitFor();
      },
    },
    {
      name: 'A subagent stays quiet, an agent error notifies',
      steps: 'A subagent writes an idle event, then the main agent writes an error.',
      expected: 'Only **Agent stopped on an error** is added, with the provider message.',
      isIssueTest: true,
      async run({ devaim }) {
        writeDevaimFile(devaim, 'agent-event.json', { type: 'idle', at: new Date().toISOString(), sessionId: 'ses_subagent' });
        await devaim.page.waitForTimeout(1000);
        writeDevaimFile(devaim, 'agent-event.json', {
          type: 'error',
          at: new Date().toISOString(),
          sessionId: MAIN_SESSION_ID,
          message: 'Quota exceeded for the model',
        });
        await findBell(devaim.page, 2).waitFor();
        await expectNotificationTitles(devaim, ['Agent stopped on an error', 'Agent finished', 'Investigation done', 'Setup failed']);
        await expectDesktopTitles(devaim, ['Agent finished', 'Agent stopped on an error']);
      },
    },
    {
      name: 'A missed scheduled run opens the scheduled tasks',
      steps: 'A scheduled task was due two days ago. Wait for the scheduler, then click **Scheduled task missed** in the bell.',
      expected: 'The notification says the task did not run on time, and a click opens **Scheduled tasks**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        writeMissedTask(devaim);
        await devaim.page.getByRole('button', { name: /^Notifications \(unread: 1\)$/ }).waitFor({ timeout: SCHEDULER_CHECK_TIMEOUT_MS });
        await openNotificationList(devaim);
        await capture('2-notification-list', findNotificationList(devaim));
        await devaim.page.getByRole('button', { name: /^Unread: Scheduled task missed/ }).click();
        await devaim.page.getByRole('heading', { name: 'Scheduled tasks' }).first().waitFor();
      },
    },
    {
      name: 'The keyboard reaches the notifications before Clear',
      steps: 'Focus the bell, press Enter, then Escape.',
      expected: 'Enter opens the list with the focus on the first notification. Escape closes it and gives the focus back to the bell.',
      async run({ devaim }) {
        await findAnyBell(devaim).focus();
        await devaim.page.keyboard.press('Enter');
        await devaim.page.waitForFunction(() => document.activeElement?.classList.contains('notification-item'));
        await devaim.page.keyboard.press('Escape');
        await devaim.page.waitForFunction(() => document.activeElement?.getAttribute('aria-haspopup') === 'dialog');
      },
    },
    {
      name: 'A kind turned off in Settings stays silent',
      steps: 'In **Settings → Notifications**, turn off **Errors**. The main agent writes another error.',
      expected: 'The four switches are in separate cards. No notification is added.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
        await devaim.page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Notifications' }).click();
        await devaim.page.getByRole('switch', { name: 'Errors' }).click();
        await capture('3-notification-settings', devaim.page.locator('.settings-section:visible'));
        const countBefore = await countStoredNotifications(devaim);
        writeDevaimFile(devaim, 'agent-event.json', {
          type: 'error',
          at: new Date().toISOString(),
          sessionId: MAIN_SESSION_ID,
          message: 'Quota',
        });
        await devaim.page.waitForTimeout(1000);
        const countAfter = await countStoredNotifications(devaim);
        if (countAfter !== countBefore) throw new Error(`A muted error added a notification: ${countBefore} became ${countAfter}.`);
      },
    },
    {
      name: 'Clear empties the list',
      steps: 'Open the bell and click **Clear**.',
      expected: 'The list says **No notification yet.** and **Clear** is hidden.',
      async run({ devaim }) {
        await openNotificationList(devaim);
        await findNotificationList(devaim).getByRole('button', { name: 'Clear' }).click();
        await findAnyBell(devaim).click();
        await findNotificationList(devaim).getByText('No notification yet.').waitFor();
        if (await findNotificationList(devaim).getByRole('button', { name: 'Clear' }).isVisible()) throw new Error('Clear is shown.');
      },
    },
  ],
};

async function openNotificationList(devaim: DevaimSession): Promise<void> {
  if (await findNotificationList(devaim).isVisible()) return;
  await findAnyBell(devaim).click();
  await findNotificationList(devaim).waitFor();
}

function findNotificationList(devaim: DevaimSession) {
  return devaim.page.getByRole('dialog', { name: 'Notifications' });
}

function findAnyBell(devaim: DevaimSession) {
  return devaim.page.getByRole('complementary').getByRole('button', { name: /^Notifications/ });
}

function findBell(page: Page, unreadCount: number) {
  return page.getByRole('button', { name: unreadCount === 0 ? 'Notifications' : `Notifications (unread: ${unreadCount})`, exact: true });
}

function writeDevaimFile(devaim: DevaimSession, fileName: string, content: unknown): void {
  const { worktreePath } = devaim.fetchProject(BUG_ISSUE.number);
  fs.writeFileSync(path.join(worktreePath, '.devaim', fileName), JSON.stringify(content));
}

function recordMainSession(devaim: DevaimSession): void {
  const projectsPath = path.join(devaim.rootPath, 'user-data', 'projects.json');
  const projects = JSON.parse(fs.readFileSync(projectsPath, 'utf8')) as Project[];
  const recordedProjects = projects.map((project) =>
    project.issue.number === BUG_ISSUE.number ? { ...project, agentSessionId: MAIN_SESSION_ID } : project,
  );
  fs.writeFileSync(projectsPath, JSON.stringify(recordedProjects));
}

function writeMissedTask(devaim: DevaimSession): void {
  const dayMs = 24 * 60 * 60 * 1000;
  const task = {
    id: 'monday-release',
    name: 'Monday release',
    prompt: 'Prepare the release notes.',
    schedule: { kind: 'once', at: new Date(Date.now() - 2 * dayMs).toISOString() },
    projectId: null,
    model: null,
    variant: null,
    isAutoApproved: false,
    isEnabled: true,
    createdAt: new Date(Date.now() - 3 * dayMs).toISOString(),
    lastScheduledFor: null,
    lastRun: null,
  };
  fs.writeFileSync(path.join(devaim.rootPath, 'user-data', 'scheduled-tasks.json'), JSON.stringify([task]));
}

async function setWindowInFront(devaim: DevaimSession, isInFront: boolean): Promise<void> {
  await devaim.app.evaluate(({ BrowserWindow }, value) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window) window.isFocused = () => value;
  }, isInFront);
}

async function expectNotificationTitles(devaim: DevaimSession, expectedTitles: string[]): Promise<void> {
  await openNotificationList(devaim);
  const titles = await devaim.page
    .locator('.notification-title')
    .evaluateAll((elements) => elements.map((element) => element.lastChild?.textContent ?? ''));
  await devaim.page.keyboard.press('Escape');
  if (titles.join('|') !== expectedTitles.join('|')) throw new Error(`The bell lists ${titles.join(', ')}.`);
}

async function expectDesktopTitles(devaim: DevaimSession, expectedTitles: string[]): Promise<void> {
  const titles = await devaim.app.evaluate(() => {
    const { shownNotifications } = globalThis as unknown as { shownNotifications: Electron.Notification[] };
    return shownNotifications.map((notification) => notification.title);
  });
  if (titles.join('|') !== expectedTitles.join('|')) throw new Error(`macOS showed ${titles.join(', ') || 'nothing'}.`);
}

async function countStoredNotifications(devaim: DevaimSession): Promise<number> {
  const notificationsPath = path.join(devaim.rootPath, 'user-data', 'notifications.json');
  return (JSON.parse(fs.readFileSync(notificationsPath, 'utf8')) as unknown[]).length;
}
