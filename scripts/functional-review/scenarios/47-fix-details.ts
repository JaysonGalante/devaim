import fs from 'node:fs';
import path from 'node:path';
import type { Locator } from 'playwright';
import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from '#e2e-support/project-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

const BUG_ISSUE = { number: 101, title: 'CSV import ignores the row limit' };
const DETAILED_FIX = {
  id: 'count-monthly-invites',
  title: 'Count the users invited this month',
  summary: 'Load the monthly count before the import, then add the batch size before comparing with the limit.',
  details: [
    '## Files to change',
    '',
    '- `src/users/invite-users.ts`: count the users invited this month before the import.',
    '- `src/users/invite-users.unit.test.ts`: add the case of a CSV over the limit.',
    '',
    '## Steps',
    '',
    '1. Load the number of users invited since the first day of the month.',
    '2. Add the rows of the batch, then compare with the limit.',
    '',
    '## Trade-offs',
    '',
    '- One more query for each import.',
  ].join('\n'),
  effort: 'S',
  risk: 'low',
};
const PLAIN_FIX = {
  id: 'check-each-batch',
  title: 'Check the limit for each batch',
  summary: 'Stop the import at the first batch over the limit and list the rows left out.',
  effort: 'M',
  risk: 'medium',
};
const TAB_PRESSES = 4;

export const scenario: ReviewScenario = {
  issue: 47,
  title: 'Show the details of a possible fix before implementing it',
  setup: [
    'devaim starts on demo data. A bug investigation is created from the issue #101.',
    'The agent is the test double: the review writes `.devaim/investigation-status.json` as the real agent would, with two fixes. The first has Markdown details, the second has none.',
  ],
  notes: [],
  launch: {},
  accessibility: { label: 'the Details dialog of a fix', open: openDetailedFixDialog, selector: 'dialog.dialog' },
  cases: [
    {
      name: 'The brief asks for the details of each fix',
      steps: 'Create a bug investigation from the issue #101 and read `.devaim/brief.md`.',
      expected: 'The brief asks the agent to fill `details` for each fix, in Markdown, and the status file example has a `details` field.',
      isIssueTest: true,
      async run({ devaim }) {
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
        const brief = fs.readFileSync(path.join(devaim.fetchProject(BUG_ISSUE.number).worktreePath, '.devaim', 'brief.md'), 'utf8');
        if (!brief.includes('- `details`: fill it for each fix, in Markdown')) throw new Error('The brief does not ask for the details.');
        if (!brief.includes('"details": "## Files to change')) throw new Error('The status file example has no details.');
      },
    },
    {
      name: 'Each fix card has Details',
      steps: 'The agent writes the status file with the two fixes.',
      expected: 'Each card shows **Details** next to **Implement this fix**. Screen readers hear "Details of" and the fix title.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        writeInvestigationStatus(devaim, { status: 'investigating', confidence: 82, fixes: [DETAILED_FIX, PLAIN_FIX] });
        await findDetailsButton(devaim, DETAILED_FIX.title).waitFor();
        await findDetailsButton(devaim, PLAIN_FIX.title).waitFor();
        await capture('1-fix-cards', devaim.page.locator('.fix-list'));
      },
    },
    {
      name: 'Details shows the title, the effort, the risk and the details',
      steps: 'Click **Details** on **Count the users invited this month**.',
      expected: 'A dialog named after the fix shows its title, **Effort S** and **Low risk**, then the details.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openDetailedFixDialog(devaim);
        const dialog = devaim.page.getByRole('dialog', { name: DETAILED_FIX.title });
        const title = await dialog.locator('.dialog-title').textContent();
        const pills = (await dialog.locator('.pill').allTextContents()).join(', ');
        if (title !== DETAILED_FIX.title) throw new Error(`The dialog title is ${title}.`);
        if (pills !== 'Effort S, Low risk') throw new Error(`The dialog shows ${pills}.`);
        await capture('2-details-dialog', dialog);
      },
    },
    {
      name: 'The details are shown as Markdown',
      steps: 'Look at the details in the dialog.',
      expected:
        'The headings, the lists and the code are formatted, and the `##` headings are one level below the dialog title. No `##` or backtick is left.',
      isIssueTest: true,
      async run({ devaim }) {
        const details = devaim.page.getByRole('dialog', { name: DETAILED_FIX.title }).locator('.fix-details');
        const headings = (await details.locator('h3').allTextContents()).join(', ');
        const codeCount = await details.locator('li code').count();
        const text = (await details.textContent()) ?? '';
        if (headings !== 'Files to change, Steps, Trade-offs') throw new Error(`The headings are ${headings || 'missing'}.`);
        if (codeCount !== 2) throw new Error(`${codeCount} file names are formatted as code.`);
        if (/##|`/.test(text)) throw new Error('Raw Markdown signs are shown.');
      },
    },
    {
      name: 'The dialog keeps the focus, Escape closes it, the focus goes back to Details',
      steps: `Close the dialog. Move the focus to **Details**, press Enter, press Tab ${TAB_PRESSES} times and Shift+Tab ${TAB_PRESSES} times, then Escape.`,
      expected:
        'Tab and Shift+Tab stay on **Close** and **Implement this fix**. Escape closes the dialog and the focus is back on **Details**.',
      isIssueTest: true,
      async run({ devaim }) {
        await closeDialog(devaim);
        await findDetailsButton(devaim, DETAILED_FIX.title).focus();
        await devaim.page.keyboard.press('Enter');
        await devaim.page.getByRole('dialog', { name: DETAILED_FIX.title }).waitFor();
        for (const key of [...Array<string>(TAB_PRESSES).fill('Tab'), ...Array<string>(TAB_PRESSES).fill('Shift+Tab')]) {
          await devaim.page.keyboard.press(key);
          if (!(await isFocusInDialog(devaim))) throw new Error(`${key} moved the focus out of the dialog.`);
        }
        await devaim.page.keyboard.press('Escape');
        await devaim.page.locator('dialog').waitFor({ state: 'detached' });
        if (!(await isFocused(findDetailsButton(devaim, DETAILED_FIX.title)))) throw new Error('The focus is not on Details.');
      },
    },
    {
      name: 'A fix without details shows its summary',
      steps: 'Click **Details** on **Check the limit for each batch**.',
      expected: 'The dialog shows **Effort M**, **Medium risk**, the summary, then "The agent gave no details for this fix."',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await findDetailsButton(devaim, PLAIN_FIX.title).click();
        const dialog = devaim.page.getByRole('dialog', { name: PLAIN_FIX.title });
        const texts = (await dialog.locator('p:visible').allTextContents()).join(' | ');
        if (texts !== `${PLAIN_FIX.summary} | The agent gave no details for this fix.`) throw new Error(`The dialog says ${texts}.`);
        await capture('3-fix-without-details', dialog);
      },
    },
    {
      name: 'Implement this fix in the dialog sends the fix and closes the dialog',
      steps: 'In the same dialog, click **Implement this fix**.',
      expected: 'The dialog closes. The agent gets the fix, and the card shows **Chosen** and **Send to the agent again**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.getByRole('dialog', { name: PLAIN_FIX.title }).getByRole('button', { name: 'Implement this fix' }).click();
        await devaim.page.locator('dialog').waitFor({ state: 'detached' });
        const card = findFixCard(devaim, PLAIN_FIX.title);
        await card.getByRole('button', { name: 'Send to the agent again' }).waitFor();
        await card.getByText('Chosen', { exact: true }).waitFor();
        await devaim.page
          .getByRole('article', { name: 'You' })
          .filter({ hasText: `Implement the fix "${PLAIN_FIX.title}"` })
          .waitFor();
        await capture('4-fix-chosen', devaim.page.locator('.fix-list'));
      },
    },
    {
      name: 'The dialog of the chosen fix offers to send it again',
      steps: 'Click **Details** on **Check the limit for each batch** again.',
      expected: 'The dialog shows **Send to the agent again** instead of **Implement this fix**, like the card.',
      async run({ devaim, capture }) {
        await findDetailsButton(devaim, PLAIN_FIX.title).click();
        const dialog = devaim.page.getByRole('dialog', { name: PLAIN_FIX.title });
        await dialog.getByRole('button', { name: 'Send to the agent again' }).waitFor();
        await capture('5-chosen-fix-dialog', dialog);
        await closeDialog(devaim);
      },
    },
    {
      name: 'The focus goes back to Details when the agent rewrote the fixes meanwhile',
      steps: 'Open **Details** of the first fix with the keyboard. The agent rewrites the status file. Press Escape.',
      expected: 'The cards are rebuilt behind the dialog, and the focus still goes back to **Details**.',
      async run({ devaim }) {
        await findDetailsButton(devaim, DETAILED_FIX.title).focus();
        await devaim.page.keyboard.press('Enter');
        await devaim.page.getByRole('dialog', { name: DETAILED_FIX.title }).waitFor();
        writeInvestigationStatus(devaim, { status: 'investigating', confidence: 90, fixes: [DETAILED_FIX, PLAIN_FIX] });
        await devaim.page.getByText('90%').waitFor();
        await devaim.page.keyboard.press('Escape');
        await devaim.page.locator('dialog').waitFor({ state: 'detached' });
        if (!(await isFocused(findDetailsButton(devaim, DETAILED_FIX.title)))) throw new Error('The focus is not on Details.');
      },
    },
    {
      name: 'A fix that the agent removed meanwhile is not sent',
      steps:
        'Open **Details** of the first fix. The agent rewrites the status file without it. Close the dialog. Then the agent writes both fixes again.',
      expected:
        'The dialog says "The agent removed this fix. Pick another one.", and **Implement this fix** is not available. The chosen fix stays the same.',
      async run({ devaim, capture }) {
        await openDetailedFixDialog(devaim);
        writeInvestigationStatus(devaim, { status: 'investigating', confidence: 90, fixes: [PLAIN_FIX] });
        await findDetailsButton(devaim, DETAILED_FIX.title).waitFor({ state: 'detached' });
        const dialog = devaim.page.getByRole('dialog', { name: DETAILED_FIX.title });
        await dialog.getByRole('alert').getByText('The agent removed this fix. Pick another one.').waitFor();
        if (await dialog.getByRole('button', { name: 'Implement this fix' }).isEnabled()) throw new Error('The removed fix can be sent.');
        await capture('6-removed-fix', dialog);
        await closeDialog(devaim);
        const chosenFixId = devaim.fetchProject(BUG_ISSUE.number).chosenFixId;
        const sentCount = await devaim.page
          .getByRole('article', { name: 'You' })
          .filter({ hasText: `Implement the fix "${DETAILED_FIX.title}"` })
          .count();
        if (chosenFixId !== PLAIN_FIX.id) throw new Error(`The chosen fix became ${chosenFixId}.`);
        if (sentCount > 0) throw new Error('The removed fix was sent to the agent.');
        writeInvestigationStatus(devaim, { status: 'investigating', confidence: 90, fixes: [DETAILED_FIX, PLAIN_FIX] });
        await findDetailsButton(devaim, DETAILED_FIX.title).waitFor();
      },
    },
  ],
};

async function openDetailedFixDialog(devaim: DevaimSession): Promise<void> {
  const dialog = devaim.page.getByRole('dialog', { name: DETAILED_FIX.title });
  if (await dialog.isVisible()) return;
  await findDetailsButton(devaim, DETAILED_FIX.title).click();
  await dialog.locator('.fix-details').waitFor();
}

async function closeDialog(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await devaim.page.locator('dialog').waitFor({ state: 'detached' });
}

function findDetailsButton(devaim: DevaimSession, fixTitle: string) {
  return devaim.page.getByRole('button', { name: `Details of ${fixTitle}` });
}

function findFixCard(devaim: DevaimSession, fixTitle: string) {
  return devaim.page.locator('.fix', { has: devaim.page.getByRole('heading', { name: fixTitle }) });
}

async function isFocusInDialog(devaim: DevaimSession): Promise<boolean> {
  return devaim.page.evaluate(() => Boolean(document.activeElement?.closest('dialog')));
}

async function isFocused(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => element === document.activeElement);
}

function writeInvestigationStatus(devaim: DevaimSession, status: object): void {
  const { worktreePath } = devaim.fetchProject(BUG_ISSUE.number);
  fs.writeFileSync(path.join(worktreePath, '.devaim', 'investigation-status.json'), JSON.stringify(status));
}
