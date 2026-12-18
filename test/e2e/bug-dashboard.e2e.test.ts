import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';

const BUG_ISSUE = { number: 101, title: 'CSV invite ignores the new users limit' };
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

describe('bug dashboard', () => {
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

      const texts = await devaim.page.getByRole('dialog', { name: PLAIN_FIX.title }).locator('p').allTextContents();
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

  it('sends nothing, and says why, when the agent removed the fix while its dialog was open', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openBugDashboardWithFixes(devaim);
    await findDetailsButton(devaim, DETAILED_FIX.title).click();
    writeInvestigationStatus(devaim, { fixes: [PLAIN_FIX] });
    await findDetailsButton(devaim, DETAILED_FIX.title).waitFor({ state: 'detached' });

    await devaim.page.getByRole('dialog', { name: DETAILED_FIX.title }).getByRole('button', { name: 'Implement this fix' }).click();

    await devaim.page.getByRole('alert').filter({ hasText: 'The agent removed this fix. Pick another one.' }).waitFor();
    const outcome = {
      chosenFixId: devaim.fetchProject(BUG_ISSUE.number).chosenFixId,
      sendAgainButtons: await devaim.page.getByRole('button', { name: 'Send to the agent again' }).count(),
      sentMessages: await devaim.page
        .getByRole('tabpanel', { name: 'Agent' })
        .getByRole('region', { name: 'Terminal output' })
        .getByText('Implement the fix')
        .count(),
    };
    assert.deepEqual(outcome, { chosenFixId: null, sendAgainButtons: 0, sentMessages: 0 });
  });
});

async function openBugDashboardWithFixes(devaim: DevaimSession, fixes: object[] = [DETAILED_FIX, PLAIN_FIX]): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
  await devaim.page.getByRole('tabpanel', { name: 'Agent' }).getByText('Looking at the code paths that send the invitations…').waitFor();
  writeInvestigationStatus(devaim, { fixes });
  await devaim.page
    .getByRole('article')
    .nth(fixes.length - 1)
    .waitFor();
}

function writeInvestigationStatus(devaim: DevaimSession, status: object): void {
  const { worktreePath } = devaim.fetchProject(BUG_ISSUE.number);
  fs.writeFileSync(path.join(worktreePath, '.devaim', 'investigation-status.json'), JSON.stringify(status));
}

function findDetailsButton(devaim: DevaimSession, fixTitle: string) {
  return devaim.page.getByRole('button', { name: `Details of ${fixTitle}` });
}
