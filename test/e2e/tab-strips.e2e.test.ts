import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';
import { findReview, findReviewButton } from './support/review-steps.ts';
import { waitForFocus } from './support/wait-until.ts';

const FEATURE_ISSUE_TITLE = 'Bulk archive of board cards';
const DRI_ISSUE_TITLE = 'Weekly reminders by team lead';

describe('tab strips', () => {
  it('stops once on a tab strip, on its selected tab', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProject(devaim);
    await devaim.page.getByRole('tab', { name: 'Git tree', exact: true }).click();
    await devaim.page.getByRole('region', { name: FEATURE_ISSUE_TITLE }).getByRole('button', { name: 'Delete', exact: true }).focus();

    await devaim.page.keyboard.press('Tab');
    const firstStop = await readFocusedText(devaim);
    await devaim.page.keyboard.press('Tab');
    const isRefreshFocused = await waitForFocus(devaim.page.getByRole('button', { name: 'Refresh' }));

    assert.deepEqual({ firstStop, isRefreshFocused }, { firstStop: 'Git tree', isRefreshFocused: true });
  });

  itParam(
    'moves the focus from the ${value.from} tab to the ${value.to} tab with ${value.key}',
    [
      { from: 'Issue', key: 'ArrowRight', to: 'Decisions' },
      { from: 'Decisions', key: 'ArrowLeft', to: 'Issue' },
      { from: 'Changes', key: 'ArrowRight', to: 'Issue' },
      { from: 'Issue', key: 'ArrowLeft', to: 'Changes' },
      { from: 'Git tree', key: 'Home', to: 'Issue' },
      { from: 'Git tree', key: 'End', to: 'Changes' },
    ],
    async ({ from, key, to }) => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createFeatureProject(devaim);
      await devaim.page.getByRole('tab', { name: from, exact: true }).click();

      await devaim.page.keyboard.press(key);

      assert.equal(await readFocusedText(devaim), to);
    },
  );

  it('opens the tab reached with an arrow key', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProject(devaim);
    await devaim.page.getByRole('tab', { name: 'Issue', exact: true }).click();

    await devaim.page.keyboard.press('ArrowRight');

    const state = {
      selectedTab: await devaim.page.getByRole('tablist', { name: 'Documents' }).getByRole('tab', { selected: true }).textContent(),
      isDecisionsShown: await devaim.page.getByText('Decisions settled with the agent', { exact: true }).isVisible(),
    };
    assert.deepEqual(state, { selectedTab: 'Decisions', isDecisionsShown: true });
  });

  it('moves the focus straight to the tab reached with an arrow key, not into the terminal it opens', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProject(devaim);
    await devaim.page.getByRole('tabpanel', { name: 'Agent' }).getByText('Looking at the code paths that send the invitations…').waitFor();
    await devaim.page.getByRole('tab', { name: 'Agent', exact: true }).focus();
    await recordFocusPath(devaim);

    await devaim.page.keyboard.press('ArrowRight');

    await devaim.page
      .getByRole('tabpanel', { name: 'Shell' })
      .getByRole('textbox', { name: 'Terminal input' })
      .waitFor({ state: 'attached' });
    assert.deepEqual(await readFocusPath(devaim), ['Shell']);
  });

  it('moves the focus straight to the Review tab reached with an arrow key, not into the open review session', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProject(devaim);
    await runFunctionalReview(devaim);
    await devaim.page.getByRole('tab', { name: 'Git tree', exact: true }).click();
    await devaim.page.getByRole('tab', { name: 'Git tree', exact: true }).focus();
    await recordFocusPath(devaim);

    await devaim.page.keyboard.press('ArrowRight');

    await devaim.page
      .getByRole('tabpanel', { name: 'Review' })
      .getByRole('textbox', { name: 'Terminal input' })
      .waitFor({ state: 'attached' });
    assert.deepEqual(await readFocusPath(devaim), ['Review']);
  });

  it('moves the focus straight to the Mockups tab reached with an arrow key, not onto the mockup it shows', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: DRI_ISSUE_TITLE, typeLabel: 'domain.projectTypes.dri.label' });
    await devaim.page.getByRole('tab', { name: 'Dashboard', exact: true }).focus();
    await recordFocusPath(devaim);

    await devaim.page.keyboard.press('ArrowRight');

    await devaim.page.getByRole('button', { name: /Team list/ }).waitFor();
    assert.deepEqual(await readFocusPath(devaim), ['Mockups']);
  });

  it('leaves an exited shell stopped when End is pressed on the Shell tab, already the last one', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProject(devaim);
    const exitStatus = await exitShell(devaim);
    await devaim.page.getByRole('tab', { name: 'Shell', exact: true }).focus();

    await devaim.page.keyboard.press('End');

    const state = { focusedTab: await readFocusedText(devaim), isExitShown: await exitStatus.isVisible() };
    assert.deepEqual(state, { focusedTab: 'Shell', isExitShown: true });
  });

  it('moves the focus into the terminal of a tab clicked with the mouse', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProject(devaim);

    await devaim.page.getByRole('tab', { name: 'Shell', exact: true }).click();

    const isInShell = await devaim.page
      .getByRole('tabpanel', { name: 'Shell' })
      .evaluate((panel) => panel.contains(document.activeElement));
    assert.equal(isInShell, true);
  });

  it('links each tab to the panel it opens', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProject(devaim);

    const link = await devaim.page.getByRole('tab', { name: 'Issue', exact: true }).evaluate((tab) => {
      const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
      return {
        panelRole: panel?.getAttribute('role'),
        panelLabel: document.getElementById(panel?.getAttribute('aria-labelledby') ?? '')?.textContent,
      };
    });

    assert.deepEqual(link, { panelRole: 'tabpanel', panelLabel: 'Issue' });
  });
});

async function createFeatureProject(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
}

async function runFunctionalReview(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('tab', { name: 'Review', exact: true }).click();
  const review = findReview(devaim, 'Functional review');
  await findReviewButton(review, 'Run').click();
  await review.getByText('Running', { exact: true }).waitFor();
}

async function exitShell({ page }: DevaimSession) {
  await page.getByRole('tab', { name: 'Shell', exact: true }).click();
  await page
    .getByRole('tabpanel', { name: 'Shell' })
    .getByRole('region', { name: 'Terminal output' })
    .getByText(/\S/)
    .filter({ visible: true })
    .first()
    .waitFor();
  await page.keyboard.type('exit 0');
  await page.keyboard.press('Enter');
  const exitStatus = page.getByRole('status').getByText('The process ended with code 0.', { exact: true });
  await exitStatus.waitFor();
  return exitStatus;
}

function readFocusedText({ page }: DevaimSession) {
  return page.evaluate(() => document.activeElement?.textContent);
}

async function recordFocusPath({ page }: DevaimSession): Promise<void> {
  await page.evaluate(() => {
    const focusPath: string[] = [];
    Object.assign(window, { focusPath });
    document.addEventListener('focusin', (event) => {
      const control = event.target as Element;
      focusPath.push(control.getAttribute('aria-label') ?? control.textContent ?? '');
    });
  });
}

function readFocusPath({ page }: DevaimSession) {
  return page.evaluate(() => (window as unknown as { focusPath: string[] }).focusPath);
}
