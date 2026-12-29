import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import type { ElectronApplication, Locator } from 'playwright';
import { type SendApi, buildSessionId } from '#shared/contract';
import { readAccessibleDescription } from './support/accessibility-tree.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { isProcessAlive, listProcessTree } from './support/process-tree.ts';
import {
  createProjectFromAssignedIssue,
  startAgentAndHangupProofShell,
  startAgentAndShell,
  startNewProject,
  waitForAgent,
} from './support/project-steps.ts';
import { findReview, findReviewButton, findReviewViewer } from './support/review-steps.ts';

const FEATURE_ISSUE_TITLE = 'Bulk archive of board cards';
const LEAVE_HINT = 'Press Ctrl+Tab or Ctrl+Shift+Tab to leave the terminal.';

describe('terminals', () => {
  it('sends Tab to the program and keeps the focus in the terminal', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const terminal = await focusShellTerminal(devaim);

    await runEcho(devaim);
    await devaim.page.keyboard.type('left');
    await devaim.page.keyboard.press('Tab');
    await devaim.page.keyboard.type('right');
    await devaim.page.keyboard.press('Enter');

    await terminal
      .getByText(/^left\s+right\s*$/)
      .first()
      .waitFor();
    assert.equal(await terminal.evaluate((region) => region.contains(document.activeElement)), true);
  });

  it('keeps Ctrl+Tab away from the program', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const terminal = await focusShellTerminal(devaim);

    await runEcho(devaim);
    await devaim.page.keyboard.type('x');
    await devaim.page.keyboard.press('Control+Tab');
    await terminal.getByRole('textbox', { name: 'Terminal input' }).focus();
    await devaim.page.keyboard.type('y');
    await devaim.page.keyboard.press('Enter');

    // The terminal shows what is typed, then the program writes it back. xterm measures its letters in a hidden element, such as "xxxx": only
    // a whole line tells them apart.
    const lines = terminal.getByText(/^xy\s*$/);
    await lines.nth(1).waitFor();
    assert.equal(await lines.count(), 2);
  });

  it('moves the focus from a review session to the next control with Ctrl+Tab', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await focusReviewSession(devaim);

    await devaim.page.keyboard.press('Control+Tab');

    assert.deepEqual(await describeFocusedControl(devaim), { name: 'Resize the panels', review: null, isFocusVisible: true });
  });

  it('moves the focus from a review session to the Session button of its review with Ctrl+Shift+Tab', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await focusReviewSession(devaim);

    await devaim.page.keyboard.press('Control+Shift+Tab');

    assert.deepEqual(await describeFocusedControl(devaim), { name: 'Session', review: 'Functional review', isFocusVisible: true });
  });

  it('keeps the focus ring on the control reached with Ctrl+Shift+Tab when the review ends', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await focusReviewSession(devaim);
    await devaim.page.keyboard.press('Control+Shift+Tab');

    await endFunctionalReview(devaim);

    await findReview(devaim, 'Functional review').getByText('Finished', { exact: true }).waitFor();
    assert.deepEqual(await describeFocusedControl(devaim), { name: 'Session', review: 'Functional review', isFocusVisible: true });
  });

  it('moves the focus from the Shell terminal to the Shell tab with Ctrl+Shift+Tab', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await focusShellTerminal(devaim);

    await devaim.page.keyboard.press('Control+Shift+Tab');

    assert.deepEqual(await describeFocusedControl(devaim), { name: 'Shell', review: null, isFocusVisible: true });
  });

  it('moves the focus from the Shell terminal to the Shell tab with Ctrl+Shift+Tab when the Setup tab follows it', async () => {
    const devaim = await launchDevaim({ settings: { setupCommand: 'exit 1' } });
    after(() => devaim.close());
    await focusShellTerminalAfterFailedSetup(devaim);

    await devaim.page.keyboard.press('Control+Shift+Tab');

    assert.deepEqual(await describeFocusedControl(devaim), { name: 'Shell', review: null, isFocusVisible: true });
  });

  it('draws the whole focus ring of the Shell tab reached with Ctrl+Shift+Tab', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await focusShellTerminal(devaim);

    await devaim.page.keyboard.press('Control+Shift+Tab');

    const ring = await devaim.page.evaluate(() => {
      const tab = document.activeElement as HTMLElement;
      const strip = tab.closest('[role="tablist"]') as HTMLElement;
      const style = getComputedStyle(tab);
      const reach = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
      const tabBox = tab.getBoundingClientRect();
      const stripBox = strip.getBoundingClientRect();
      const [left, top] = [stripBox.left + strip.clientLeft, stripBox.top + strip.clientTop];
      return {
        tab: tab.textContent,
        isInsideTheStrip:
          tabBox.left - reach >= left &&
          tabBox.top - reach >= top &&
          tabBox.right + reach <= left + strip.clientWidth &&
          tabBox.bottom + reach <= top + strip.clientHeight,
      };
    });

    assert.deepEqual(ring, { tab: 'Shell', isInsideTheStrip: true });
  });

  it('shows how to leave the terminal under its last line, only while it has the focus', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const terminal = await focusShellTerminal(devaim);

    const hintWhileFocused = await describeLeaveHint(devaim);
    await terminal.getByRole('textbox', { name: 'Terminal input' }).blur();
    const hintAfterBlur = await describeLeaveHint(devaim);

    assert.deepEqual(
      { hintWhileFocused, hintAfterBlur },
      { hintWhileFocused: { isShown: true, isBelowTheRows: true }, hintAfterBlur: { isShown: false, isBelowTheRows: true } },
    );
  });

  it('tells screen readers how to leave the terminal', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await focusShellTerminal(devaim);

    const description = await readAccessibleDescription(
      devaim.page.getByRole('tabpanel', { name: 'Shell' }).getByRole('textbox', { name: 'Terminal input' }),
    );

    assert.equal(description, LEAVE_HINT);
  });

  it('quits in time when a terminal start reaches devaim while it quits', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startAgent(devaim);
    await startShellWhileQuitting(devaim.app, devaim.fetchProjectByTitle(FEATURE_ISSUE_TITLE).id);

    const closing = await devaim.close();

    assert.deepEqual(closing, { hasQuitInTime: true });
  });

  it('quits in time and ends the program of the Shell tab when it ignores SIGHUP', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startAgentAndHangupProofShell(devaim);
    const appProcessIds = listProcessTree(devaim.app.process());

    const { hasQuitInTime } = await devaim.close();

    assert.deepEqual(
      { hasQuitInTime, survivingProcessIds: appProcessIds.filter(isProcessAlive) },
      { hasQuitInTime: true, survivingProcessIds: [] },
    );
  });
});

async function focusShellTerminal(devaim: DevaimSession): Promise<Locator> {
  const terminal = await startAgentAndShell(devaim);
  await terminal.getByRole('textbox', { name: 'Terminal input' }).focus();
  return terminal;
}

// A program that writes back each line that it gets, once it has started: its first line says so.
async function runEcho({ page }: DevaimSession): Promise<void> {
  await page.keyboard.type("printf 'echo %s\\n' starts; cat");
  await page.keyboard.press('Enter');
  await page
    .getByRole('tabpanel', { name: 'Shell' })
    .getByText(/^echo starts\s*$/)
    .waitFor();
}

async function startAgent(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
  await waitForAgent(devaim.page);
}

async function focusShellTerminalAfterFailedSetup(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
  await devaim.page.getByText('The setup failed. Read the Setup tab, then retry.').waitFor();
  await devaim.page.getByRole('tab', { name: 'Shell', exact: true }).click();
  await devaim.page.getByRole('tabpanel', { name: 'Shell' }).getByRole('textbox', { name: 'Terminal input' }).focus();
}

async function startShellWhileQuitting(app: ElectronApplication, projectId: string): Promise<void> {
  await app.evaluate(
    ({ app: electronApp, ipcMain }, shellRequest) => {
      type InvokeHandler = (event: unknown, args: unknown[]) => Promise<unknown>;
      const startTerminal = (ipcMain as unknown as { _invokeHandlers: Map<string, InvokeHandler> })._invokeHandlers.get('startTerminal');
      if (!startTerminal) throw new Error('No startTerminal handler in the main process.');
      electronApp.once('will-quit', () => {
        startTerminal({}, [shellRequest]).catch(() => {});
      });
    },
    { projectId, kind: 'shell', cols: 80, rows: 24 },
  );
}

async function focusReviewSession(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
  await devaim.page.getByRole('tab', { name: 'Review' }).click();
  const review = findReview(devaim, 'Functional review');
  await findReviewButton(review, 'Run').click();
  await review.getByText('Running', { exact: true }).waitFor();
  await findReviewViewer(devaim).getByText('Looking at the code paths that send the invitations…').waitFor();
  await findReviewViewer(devaim).getByRole('textbox', { name: 'Terminal input' }).focus();
}

async function endFunctionalReview(devaim: DevaimSession): Promise<void> {
  const sessionId = buildSessionId(devaim.fetchProjectByTitle(FEATURE_ISSUE_TITLE).id, 'review:functional-review');
  await devaim.page.evaluate((id) => (window as unknown as { devaim: SendApi }).devaim.writeTerminal(id, '\u0004'), sessionId);
}

async function describeFocusedControl({ page }: DevaimSession) {
  const focusedReview = page.getByRole('article').filter({ has: page.locator(':focus') });
  const [control, review] = await Promise.all([
    page.evaluate(() => {
      const element = document.activeElement;
      return { name: element?.textContent || element?.getAttribute('aria-label'), isFocusVisible: element?.matches(':focus-visible') };
    }),
    focusedReview.count().then((count) => (count === 1 ? focusedReview.getByRole('heading').textContent() : null)),
  ]);
  return { name: control.name, review, isFocusVisible: control.isFocusVisible };
}

async function describeLeaveHint({ page }: DevaimSession) {
  const shellPanel = page.getByRole('tabpanel', { name: 'Shell' });
  const hint = shellPanel.getByText(LEAVE_HINT);
  const rows = shellPanel.getByRole('region', { name: 'Terminal output' }).locator('.xterm-screen');
  const [hintState, rowsBox] = await Promise.all([
    hint.evaluate((element) => ({
      isShown: element.checkVisibility({ visibilityProperty: true }) && element.getBoundingClientRect().height > 1,
      top: element.getBoundingClientRect().top,
    })),
    rows.evaluate((element) => element.getBoundingClientRect().bottom),
  ]);
  return {
    isShown: hintState.isShown,
    isBelowTheRows: hintState.top >= rowsBox,
  };
}
