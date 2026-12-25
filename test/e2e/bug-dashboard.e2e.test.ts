import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { itParam } from '#test-support/it-param.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim } from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';
import { openSettingsSection } from './support/settings-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const BUG_ISSUE = { number: 101, title: 'CSV import ignores the row limit' };
// How long a second message, or a change of focus, would take to show at most.
const QUIET_MS = 600;
const LONG_LIST_LENGTH = 9;
const LONG_LINK = `https://example.atlassian.net/wiki/spaces/PRODUCT/pages/${'Weekly+reminders+by+team+lead'.repeat(5)}`;
const KEY_REPEATS = 15;
const KEY_REPEAT_MS = 40;
const DETAILED_FIX = {
  id: 'count-monthly-invites',
  title: 'Count the users invited this month',
  summary: 'Add the users invited this month before comparing with the limit.',
  details: '## Files to change\n\n- `src/invites/limit.ts`: load the monthly count.\n\n## Tests\n\n- Import 600 rows with a limit of 500.',
  effort: 'S',
  risk: 'low',
};
const PLAIN_FIX = {
  id: 'check-each-batch',
  title: 'Check the limit for each batch',
  summary: 'Stop the import at the first batch over the limit.',
  effort: 'M',
  risk: 'medium',
};
const STATUS = {
  confidence: 60,
  confidenceReason: 'The limit is read once for each batch.',
  rootCause: 'The import counts the rows of one batch only.',
  fixes: [DETAILED_FIX, PLAIN_FIX],
};

// What sent a fix twice, or more.
const TWICE = [
  { act: 'double-clicks its button', press: (_devaim: DevaimSession, button: Locator) => button.dblclick() },
  {
    act: 'holds the Enter key on its button',
    press: async ({ page }: DevaimSession, button: Locator) => {
      await button.focus();
      for (let repeats = 0; repeats < KEY_REPEATS; repeats += 1) {
        await page.keyboard.down('Enter');
        await page.waitForTimeout(KEY_REPEAT_MS);
      }
      await page.keyboard.up('Enter');
    },
  },
];

describe('bug dashboard', () => {
  it('shows how sure the agent is, the root cause and the fixes that it proposes', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());

    await openBugDashboard(devaim, STATUS);

    const dashboard = findDashboard(devaim);
    const content = {
      confidence: await dashboard.getByRole('meter', { name: 'Confidence in the root cause' }).getAttribute('aria-valuenow'),
      level: await dashboard.getByText(/^(Low|Medium|High)$/).allTextContents(),
      texts: await Promise.all([STATUS.confidenceReason, STATUS.rootCause].map((text) => dashboard.getByText(text).count())),
      fixes: await dashboard.getByRole('article').getByRole('heading').allTextContents(),
    };
    assert.deepEqual(content, { confidence: '60', level: ['Medium'], texts: [1, 1], fixes: [DETAILED_FIX.title, PLAIN_FIX.title] });
  });

  it('keeps the last valid version while the agent writes the status file, and says so', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboard(devaim, STATUS);
    const dashboard = findDashboard(devaim);
    const note = dashboard.getByText('The agent is writing the status file. The dashboard shows the last valid version.');

    writeStatusFile(devaim, '{ "confidence": 90, ');
    await note.waitFor();
    const whileWritten = await dashboard.getByText('60%').isVisible();
    writeInvestigationStatus(devaim, { ...STATUS, confidence: 90 });
    await dashboard.getByText('90%').waitFor();

    assert.deepEqual({ whileWritten, isNoteLeft: await note.isVisible() }, { whileWritten: true, isNoteLeft: false });
  });

  it('keeps the text that the user selected when the agent writes something else', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboard(devaim, STATUS);
    const dashboard = findDashboard(devaim);
    await dashboard.getByText(STATUS.rootCause).selectText();

    writeInvestigationStatus(devaim, { ...STATUS, confidence: 90 });

    await dashboard.getByText('90%').waitFor();
    assert.equal(await devaim.page.evaluate(() => getSelection()?.toString()), STATUS.rootCause);
  });

  it('keeps the title of a fix in the dashboard when it holds a long link', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());

    await openBugDashboardWithFixes(devaim, [{ ...PLAIN_FIX, title: LONG_LINK }]);

    const readRight = (element: Locator) => element.evaluate((node) => node.getBoundingClientRect().right);
    const title = findDashboard(devaim).getByRole('heading', { name: LONG_LINK });
    assert.equal((await readRight(title)) < (await readRight(findDashboard(devaim))), true);
  });

  it('says why it cannot read the status file, and keeps what it last read', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboard(devaim, STATUS);
    const dashboard = findDashboard(devaim);
    await devaim.page.getByRole('tab', { name: 'Changes' }).click();
    await answerMainProcessCalls(devaim.app, 'readDevaimFile', [{ error: 'EACCES: permission denied' }]);

    await devaim.page.getByRole('tab', { name: 'Dashboard' }).click();

    await dashboard.getByRole('alert').getByText('EACCES: permission denied').waitFor();
    assert.equal(await dashboard.getByText('60%').isVisible(), true);
  });

  it('sends a fix to the agent from its card, and marks it as chosen', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    const card = findFix(devaim, PLAIN_FIX.title);

    await card.getByRole('button', { name: 'Implement this fix' }).click();

    await card.getByRole('button', { name: 'Send to the agent again' }).waitFor();
    await findAgentOutput(devaim)
      .getByText(/Implement the fix "Check the limit for each batch"/)
      .first()
      .waitFor();
    assert.deepEqual(
      { chosenFixId: devaim.fetchProject(BUG_ISSUE.number).chosenFixId, chosen: await card.getByText('Chosen', { exact: true }).count() },
      { chosenFixId: PLAIN_FIX.id, chosen: 1 },
    );
  });

  itParam('sends a fix once when the user ${value.act}', TWICE, async ({ press }) => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    const countSent = await countMainProcessCalls(devaim.app, 'sendToAgent');
    const card = findFix(devaim, DETAILED_FIX.title);

    await press(devaim, card.getByRole('button', { name: 'Implement this fix' }));

    await card.getByRole('button', { name: 'Send to the agent again' }).waitFor();
    await devaim.page.waitForTimeout(QUIET_MS);
    assert.equal(await countSent(), 1);
  });

  it('says why a fix was not sent where the user can see it, at the end of a long list', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const fixes = Array.from({ length: LONG_LIST_LENGTH }, (_, index) => ({ ...PLAIN_FIX, id: `fix-${index}`, title: `Fix ${index}` }));
    await openBugDashboardWithFixes(devaim, fixes);
    await answerMainProcessCalls(devaim.app, 'sendToAgent', [{ error: 'The agent is busy' }]);

    await findFix(devaim, `Fix ${LONG_LIST_LENGTH - 1}`)
      .getByRole('button', { name: 'Implement this fix' })
      .click();

    const alert = findDashboard(devaim).getByRole('alert').getByText('The agent is busy');
    await alert.waitFor();
    assert.equal(await isInView(alert, findDashboard(devaim)), true);
  });

  it('shows the effort, the risk and the Markdown details of a fix in its Details dialog', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);

    await findDetailsButton(devaim, DETAILED_FIX.title).click();

    const dialog = devaim.page.getByRole('dialog', { name: DETAILED_FIX.title });
    const details = dialog.getByRole('article');
    const content = {
      pills: await dialog.getByText(/^Effort \S+$|^\S+ risk$/).allTextContents(),
      headings: await details.getByRole('heading', { level: 3 }).allTextContents(),
      listItems: await details.getByRole('listitem').allTextContents(),
    };
    assert.deepEqual(content, {
      pills: ['Effort S', 'Low risk'],
      headings: ['Files to change', 'Tests'],
      listItems: ['src/invites/limit.ts: load the monthly count.', 'Import 600 rows with a limit of 500.'],
    });
  });

  it('puts the headings of the details one level below the dialog title, down to h6', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim, [{ ...DETAILED_FIX, details: '# Plan\n\n## Files\n\n### Tests\n\n###### Notes' }]);

    await findDetailsButton(devaim, DETAILED_FIX.title).click();

    const headings = await devaim.page
      .getByRole('dialog', { name: DETAILED_FIX.title })
      .getByRole('heading')
      .evaluateAll((elements) => elements.map((element) => `${element.tagName} ${element.textContent}`));
    assert.deepEqual(headings, [`H2 ${DETAILED_FIX.title}`, 'H2 Plan', 'H3 Files', 'H4 Tests', 'H6 Notes']);
  });

  it('gives the focus back to Details when Escape closes the dialog', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    await findDetailsButton(devaim, DETAILED_FIX.title).focus();
    await devaim.page.keyboard.press('Enter');
    await devaim.page.getByRole('dialog', { name: DETAILED_FIX.title }).waitFor();

    await devaim.page.keyboard.press('Escape');

    await devaim.page.getByRole('dialog', { name: DETAILED_FIX.title, includeHidden: true }).waitFor({ state: 'detached' });
    const isDetailsFocused = await findDetailsButton(devaim, DETAILED_FIX.title).evaluate((button) => button === document.activeElement);
    assert.equal(isDetailsFocused, true);
  });

  it('gives the focus back to Details when the agent rewrote the fixes while the dialog was open', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    await findDetailsButton(devaim, DETAILED_FIX.title).focus();
    await devaim.page.keyboard.press('Enter');
    await devaim.page.getByRole('dialog', { name: DETAILED_FIX.title }).waitFor();
    writeInvestigationStatus(devaim, { confidence: 60, fixes: [DETAILED_FIX, PLAIN_FIX] });
    await devaim.page.getByText('60%').waitFor();

    await devaim.page.keyboard.press('Escape');

    await devaim.page.getByRole('dialog', { name: DETAILED_FIX.title, includeHidden: true }).waitFor({ state: 'detached' });
    const isDetailsFocused = await findDetailsButton(devaim, DETAILED_FIX.title).evaluate((button) => button === document.activeElement);
    assert.equal(isDetailsFocused, true);
  });

  itParam(
    'shows the summary of a fix whose details are ${value.label}, and says that the agent gave none',
    [
      { label: 'missing', details: undefined },
      { label: 'blank', details: ' \n\t ' },
      { label: 'not a string', details: 42 },
    ],
    async ({ details }) => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await openBugDashboardWithFixes(devaim, [{ ...PLAIN_FIX, details }]);

      await findDetailsButton(devaim, PLAIN_FIX.title).click();

      const texts = await devaim.page
        .getByRole('dialog', { name: PLAIN_FIX.title })
        .locator('p')
        .filter({ visible: true })
        .allTextContents();
      assert.deepEqual(texts, [PLAIN_FIX.summary, 'The agent gave no details for this fix.']);
    },
  );

  it('implements the fix from the Details dialog, and closes the dialog', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    await findDetailsButton(devaim, DETAILED_FIX.title).click();
    const dialog = devaim.page.getByRole('dialog', { name: DETAILED_FIX.title });

    await dialog.getByRole('button', { name: 'Implement this fix' }).click();

    await devaim.page.getByRole('dialog', { name: DETAILED_FIX.title, includeHidden: true }).waitFor({ state: 'detached' });
    await devaim.page
      .getByRole('article')
      .filter({ has: devaim.page.getByRole('heading', { name: DETAILED_FIX.title }) })
      .getByRole('button', { name: 'Send to the agent again' })
      .waitFor();
  });

  it('keeps the focus on Details once the fix sent from the dialog rebuilds the fixes', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    await findDetailsButton(devaim, DETAILED_FIX.title).focus();
    await devaim.page.keyboard.press('Enter');
    await devaim.page.getByRole('dialog', { name: DETAILED_FIX.title }).getByRole('button', { name: 'Implement this fix' }).focus();

    await devaim.page.keyboard.press('Enter');

    await devaim.page.getByRole('button', { name: 'Send to the agent again' }).waitFor();
    const isDetailsFocused = await findDetailsButton(devaim, DETAILED_FIX.title).evaluate((button) => button === document.activeElement);
    assert.equal(isDetailsFocused, true);
  });

  it('shows in the dialog what the agent changes in the fix, then sends that fix', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    await findDetailsButton(devaim, DETAILED_FIX.title).click();
    const rewritten = { ...DETAILED_FIX, title: 'Count the invitations sent this month', details: 'Read the invitations table.' };

    writeInvestigationStatus(devaim, { fixes: [rewritten, PLAIN_FIX] });
    const dialog = devaim.page.getByRole('dialog', { name: rewritten.title });
    await dialog.getByRole('article').getByText(rewritten.details).waitFor();
    await dialog.getByRole('button', { name: 'Implement this fix' }).click();

    await findAgentOutput(devaim)
      .getByText(/Implement the fix "Count the invitations sent this month"/)
      .first()
      .waitFor();
    assert.equal(await devaim.page.getByRole('dialog').count(), 0);
  });

  it('says in the dialog that the agent removed the fix, and sends nothing', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    await findDetailsButton(devaim, DETAILED_FIX.title).focus();
    await devaim.page.keyboard.press('Enter');
    const dialog = devaim.page.getByRole('dialog', { name: DETAILED_FIX.title });
    await dialog.getByRole('button', { name: 'Implement this fix' }).focus();

    writeInvestigationStatus(devaim, { fixes: [PLAIN_FIX] });
    await dialog.getByRole('alert').getByText('The agent removed this fix. Pick another one.').waitFor();
    await devaim.page.keyboard.press('Enter');
    await devaim.page.waitForTimeout(QUIET_MS);
    await devaim.page.keyboard.press('Escape');

    await dialog.waitFor({ state: 'detached' });
    const outcome = {
      chosenFixId: devaim.fetchProject(BUG_ISSUE.number).chosenFixId,
      sendAgainButtons: await devaim.page.getByRole('button', { name: 'Send to the agent again' }).count(),
      sentMessages: await findAgentOutput(devaim).getByText('Implement the fix').count(),
      isTitleFocused: await waitForFocus(findDashboard(devaim).getByRole('heading', { name: 'Possible fixes' })),
    };
    assert.deepEqual(outcome, { chosenFixId: null, sendAgainButtons: 0, sentMessages: 0, isTitleFocused: true });
  });

  it('gives the focus to the title of the fixes when the agent removes the fix that has it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    await findDetailsButton(devaim, DETAILED_FIX.title).focus();

    writeInvestigationStatus(devaim, { fixes: [PLAIN_FIX] });

    await findDetailsButton(devaim, DETAILED_FIX.title).waitFor({ state: 'detached' });
    assert.equal(await waitForFocus(findDashboard(devaim).getByRole('heading', { name: 'Possible fixes' })), true);
  });

  it('lists no connector for a project once deleted', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    await findConnector(devaim, 'curl').waitFor();
    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('main').getByRole('button', { name: 'Delete', exact: true }).click();
    await devaim.page.getByRole('heading', { name: BUG_ISSUE.title }).waitFor({ state: 'detached' });
    const countReads = await countMainProcessCalls(devaim.app, 'listConnectors');

    await openSettingsSection(devaim, 'Repositories');
    await devaim.page.getByRole('button', { name: 'Edit repo', exact: true }).click();
    const form = devaim.page.getByRole('form', { name: 'repo', exact: true });
    await form.getByLabel('Base branch', { exact: true }).fill('develop');
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await form.waitFor({ state: 'detached' });
    await devaim.page.waitForTimeout(QUIET_MS);

    assert.equal(await countReads(), 0);
  });

  it('turns off a connector for the agent, and offers to restart it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);

    await findConnector(devaim, 'GitHub CLI').click();

    await devaim.page.getByRole('button', { name: 'Restart agent' }).waitFor();
    assert.deepEqual(
      { saved: listDisabledConnectors(devaim), shown: await listConnectorsShown(devaim) },
      { saved: ['cli:gh'], shown: { 'GitHub CLI': false, curl: true } },
    );
  });

  it('saves both connectors when the user turns off a second one before the first is saved', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    const release = await holdMainProcessCalls(devaim.app, 'updateProject');

    await findConnector(devaim, 'GitHub CLI').click();
    await findConnector(devaim, 'curl').click();
    await release();

    await waitUntil(() => listDisabledConnectors(devaim).length === 2);
    assert.deepEqual(
      { saved: listDisabledConnectors(devaim), shown: await listConnectorsShown(devaim) },
      { saved: ['cli:gh', 'cli:curl'], shown: { 'GitHub CLI': false, curl: false } },
    );
  });

  it('turns a connector back on when it cannot be saved, and says why', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    await answerMainProcessCalls(devaim.app, 'updateProject', [{ error: 'ENOSPC: no space left' }]);

    await findConnector(devaim, 'GitHub CLI').click();

    await findDashboard(devaim).getByRole('alert').getByText('ENOSPC: no space left').waitFor();
    assert.deepEqual(
      { saved: listDisabledConnectors(devaim), shown: await listConnectorsShown(devaim) },
      { saved: [], shown: { 'GitHub CLI': true, curl: true } },
    );
  });

  it('keeps the focus on a connector while the connectors are read again', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    await findConnector(devaim, 'curl').waitFor();
    await devaim.page.getByRole('tab', { name: 'Changes' }).click();
    const countReads = await countMainProcessCalls(devaim.app, 'listConnectors');
    const release = await holdMainProcessCalls(devaim.app, 'listConnectors');
    await devaim.page.getByRole('tab', { name: 'Dashboard' }).click();
    await findConnector(devaim, 'curl').focus();

    await release();

    await waitUntil(async () => (await countReads()) === 1);
    await devaim.page.waitForTimeout(QUIET_MS);
    assert.equal(await findConnector(devaim, 'curl').evaluate((element) => element === document.activeElement), true);
  });
});

async function openBugDashboardWithFixes(devaim: DevaimSession, fixes: object[] = [DETAILED_FIX, PLAIN_FIX]): Promise<void> {
  await openBugDashboard(devaim, { fixes });
}

async function openBugDashboard(devaim: DevaimSession, status: { fixes: object[] }): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
  await devaim.page.getByRole('tabpanel', { name: 'Agent' }).getByText('Looking at the code paths that send the invitations…').waitFor();
  writeInvestigationStatus(devaim, status);
  await devaim.page
    .getByRole('article')
    .nth(status.fixes.length - 1)
    .waitFor();
}

function writeInvestigationStatus(devaim: DevaimSession, status: object): void {
  writeStatusFile(devaim, JSON.stringify(status));
}

function writeStatusFile(devaim: DevaimSession, content: string): void {
  const { worktreePath } = devaim.fetchProject(BUG_ISSUE.number);
  fs.writeFileSync(path.join(worktreePath, '.devaim', 'investigation-status.json'), content);
}

function findDashboard(devaim: DevaimSession): Locator {
  return devaim.page.getByRole('tabpanel', { name: 'Dashboard' });
}

function findAgentOutput(devaim: DevaimSession): Locator {
  return devaim.page.getByRole('tabpanel', { name: 'Agent' }).getByRole('region', { name: 'Terminal output' });
}

function findFix(devaim: DevaimSession, title: string): Locator {
  return devaim.page.getByRole('article').filter({ has: devaim.page.getByRole('heading', { name: title, exact: true }) });
}

function findConnector(devaim: DevaimSession, name: string): Locator {
  return findDashboard(devaim).getByRole('switch', { name });
}

async function listConnectorsShown(devaim: DevaimSession): Promise<Record<string, boolean>> {
  const names = ['GitHub CLI', 'curl'];
  const states = await Promise.all(names.map((name) => findConnector(devaim, name).isChecked()));
  return Object.fromEntries(names.map((name, index) => [name, states[index] ?? false]));
}

function listDisabledConnectors(devaim: DevaimSession): string[] {
  return devaim.fetchProject(BUG_ISSUE.number).disabledConnectors;
}

async function isInView(element: Locator, scroller: Locator): Promise<boolean> {
  const [inner, outer] = await Promise.all([element.boundingBox(), scroller.boundingBox()]);
  return inner !== null && outer !== null && inner.y >= outer.y && inner.y + inner.height <= outer.y + outer.height;
}

function findDetailsButton(devaim: DevaimSession, fixTitle: string) {
  return devaim.page.getByRole('button', { name: `Details of ${fixTitle}` });
}
