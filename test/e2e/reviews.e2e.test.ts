import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from './support/project-steps.ts';
import { findReview, findReviewButton, findReviewList, findReviewViewer } from './support/review-steps.ts';
import { addCoreSkillInSettings, openSettingsSection } from './support/settings-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const FEATURE_ISSUE_TITLE = 'Bulk archive of board cards';
// More than what a screen takes to draw itself and move the focus.
const SCREEN_SETTLES_MS = 300;
// Ends the turn of the agent in the fake OpenCode, which stays open (test/support/fake-opencode-tui.mjs).
const END_OF_TURN = 'end the turn';

describe('reviews', () => {
  it('shows the number of reviews and a scrollbar when they do not fit', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithSixReviews(devaim);

    await openReviewTab(devaim);

    await devaim.page.getByText('Reviews (6)', { exact: true }).waitFor();
    const scrollbar = await findReviewList(devaim).evaluate((list: HTMLElement) => ({
      overflows: list.scrollHeight > list.clientHeight,
      width: list.offsetWidth - list.clientWidth,
    }));
    assert.deepEqual(scrollbar, { overflows: true, width: 24 });
  });

  it('keeps the focus and the scroll on the last review when Report rebuilds the list', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithSixReviews(devaim);
    await openReviewTab(devaim);
    const list = findReviewList(devaim);
    const lastReport = findReviewButton(findReview(devaim, 'performance-review'), 'Report');
    await lastReport.focus();
    const scrollBefore = await list.evaluate((element) => element.scrollTop);

    await devaim.page.keyboard.press('Enter');

    await devaim.page.getByText('performance-review report').waitFor();
    const state = {
      isLastReportFocused: await lastReport.evaluate((button) => button === document.activeElement),
      scroll: await list.evaluate((element) => element.scrollTop),
    };
    assert.deepEqual(state, { isLastReportFocused: true, scroll: scrollBefore });
  });

  it('sends the focus to the session after Run, so the user can type in it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithSixReviews(devaim);
    await openReviewTab(devaim);
    const review = findReview(devaim, 'Functional review');
    await findReviewButton(review, 'Run').focus();

    await devaim.page.keyboard.press('Enter');

    await findReviewButton(review, 'Run again').waitFor();
    const isInSession = await findReviewViewer(devaim).evaluate((viewer) => viewer.contains(document.activeElement));
    assert.equal(isInSession, true);
  });

  it('keeps the session of a review running while its report shows', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithSixReviews(devaim);
    await openReviewTab(devaim);
    const review = findReview(devaim, 'Functional review');
    const session = findReviewViewer(devaim).getByRole('region', { name: 'Terminal output' });
    await findReviewButton(review, 'Run').click();
    await review.getByText('Running', { exact: true }).waitFor();
    await session.getByText(/\S/).filter({ visible: true }).first().waitFor();
    const countStops = await countMainProcessCalls(devaim.app, 'stopTerminal');

    await findReviewButton(review, 'Report').click();
    await session.waitFor({ state: 'hidden' });
    await findReviewButton(review, 'Session').click();

    await session.getByText(/\S/).filter({ visible: true }).first().waitFor();
    assert.deepEqual(
      { stops: await countStops(), isRunning: await review.getByText('Running', { exact: true }).isVisible() },
      { stops: 0, isRunning: true },
    );
  });

  it('shows the session of the review that the user opens, each with its own output', async () => {
    const devaim = await launchOnReviewTab();
    await runReview(devaim, 'Functional review');
    await devaim.page.keyboard.type('hello from the first');
    await devaim.page.keyboard.press('Enter');
    await findSession(devaim).getByText('> hello from the first', { exact: true }).waitFor();
    await runReview(devaim, 'Fresh review');
    const isFirstInSecond = await findSession(devaim).getByText('> hello from the first', { exact: true }).isVisible();

    await findReviewButton(findReview(devaim, 'Functional review'), 'Session').click();

    await findSession(devaim).getByText('> hello from the first', { exact: true }).waitFor();
    assert.equal(isFirstInSecond, false);
  });

  it('says that a review runs from the click on, and greys Run out until its session started', async () => {
    const devaim = await launchOnReviewTab();
    const release = await holdMainProcessCalls(devaim.app, 'startTerminal');
    const review = findReview(devaim, 'Functional review');

    await findReviewButton(review, 'Run').click();

    await review.getByText('Running', { exact: true }).waitFor();
    assert.equal(await findReviewButton(review, 'Run again').getAttribute('aria-disabled'), 'true');
    await release();
    await findReviewButton(review, 'Run again').click({ trial: true });
  });

  it('says that a review that could not start was not run, with the reason in its session', async () => {
    const devaim = await launchOnReviewTab();
    await answerMainProcessCalls(devaim.app, 'startTerminal', [{ error: 'The model is off' }]);
    const review = findReview(devaim, 'Functional review');

    await findReviewButton(review, 'Run').click();

    await findReviewViewer(devaim).getByText('Could not start: The model is off').filter({ visible: true }).first().waitFor();
    await review.getByText('Not run', { exact: true }).waitFor();
    await findReviewButton(review, 'Session').click({ trial: true });
  });

  it('says that a review runs again after Restart in its session, which takes the focus', async () => {
    const devaim = await launchOnReviewTab();
    const review = await runReview(devaim, 'Functional review');
    await endSession(devaim, review);

    await findReviewViewer(devaim).getByRole('button', { name: 'Restart' }).click();

    await review.getByText('Running', { exact: true }).waitFor();
    await waitForFocus(findReviewViewer(devaim).getByRole('textbox', { name: 'Terminal input' }));
  });

  it('asks before it stops a review that runs, and stops nothing on Cancel', async () => {
    const devaim = await launchOnReviewTab();
    const review = await runReview(devaim, 'Functional review');
    const countStops = await countMainProcessCalls(devaim.app, 'stopTerminal');
    const dialog = devaim.page.getByRole('dialog', { name: 'Run Functional review again?' });

    await findReviewButton(review, 'Run again').click();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await dialog.waitFor({ state: 'hidden' });
    const stopsOnCancel = await countStops();
    await findReviewButton(review, 'Run again').click();
    await dialog.getByRole('button', { name: 'Run again' }).click();
    await waitUntil(async () => (await countStops()) === 1);

    assert.deepEqual({ stopsOnCancel, stops: await countStops() }, { stopsOnCancel: 0, stops: 1 });
    await review.getByText('Running', { exact: true }).waitFor();
    assert.equal(await waitForFocus(findReviewViewer(devaim).getByRole('textbox', { name: 'Terminal input' })), true);
  });

  it('says that a review is finished once its agent is, and that it runs once the user writes in its session again', async () => {
    const devaim = await launchOnReviewTab();
    const review = await runReview(devaim, 'Functional review');
    const countStops = await countMainProcessCalls(devaim.app, 'stopTerminal');
    await typeInSession(devaim, END_OF_TURN);
    await review.getByText('Finished', { exact: true }).waitFor();

    await typeInSession(devaim, 'Check the dark theme too');

    await review.getByText('Running', { exact: true }).waitFor();
    await findSession(devaim).getByText('> Check the dark theme too', { exact: true }).waitFor();
    assert.equal(await countStops(), 0);
  });

  it('runs a review whose agent finished again without asking', async () => {
    const devaim = await launchOnReviewTab();
    const review = await runReview(devaim, 'Functional review');
    const countStops = await countMainProcessCalls(devaim.app, 'stopTerminal');
    await typeInSession(devaim, END_OF_TURN);
    await review.getByText('Finished', { exact: true }).waitFor();

    await findReviewButton(review, 'Run again').click();
    await waitUntil(async () => (await countStops()) === 1);

    await review.getByText('Running', { exact: true }).waitFor();
    assert.equal(await devaim.page.getByRole('dialog').count(), 0);
  });

  it('runs a review that ended again without asking', async () => {
    const devaim = await launchOnReviewTab();
    const review = await runReview(devaim, 'Functional review');
    await endSession(devaim, review);

    await findReviewButton(review, 'Run again').click();

    await review.getByText('Running', { exact: true }).waitFor();
    assert.equal(await devaim.page.getByRole('dialog').count(), 0);
  });

  it('keeps the list when it cannot be read again, with the reason, and the sessions within reach', async () => {
    const devaim = await launchOnReviewTab();
    const review = await runReview(devaim, 'Functional review');
    await findReviewButton(review, 'Report').click();
    await answerMainProcessCalls(devaim.app, 'listReviews', [{ error: 'EACCES: permission denied' }]);

    await showReviewTabAgain(devaim);

    await devaim.page
      .getByRole('tabpanel', { name: 'Review' })
      .getByRole('alert')
      .filter({ hasText: 'EACCES: permission denied' })
      .waitFor();
    await findReviewButton(review, 'Session').click();
    await findSession(devaim).getByText('Looking at the code paths that send the invitations…').waitFor();
  });

  it('keeps a review that runs in the list when its skill is turned off', async () => {
    const devaim = await launchOnReviewTab();
    await runReview(devaim, 'Fresh review');
    const functionalReview = {
      id: 'functional-review',
      label: { key: 'domain.reviews.functionalReview.label' },
      focus: 'domain.reviews.functionalReview.focus',
      isAvailable: true,
    };
    await answerMainProcessCalls(devaim.app, 'listReviews', [{ value: [functionalReview] }]);

    await showReviewTabAgain(devaim);

    await findReview(devaim, 'Accessibility check').waitFor({ state: 'detached' });
    await findReview(devaim, 'Fresh review').getByText('Running', { exact: true }).waitFor();
    await findReviewButton(findReview(devaim, 'Functional review'), 'Report').click();
    await findReviewButton(findReview(devaim, 'Fresh review'), 'Session').click();
    await findSession(devaim).getByText('Looking at the code paths that send the invitations…').waitFor();
  });

  it('shows the report of a review as the agent writes it, and keeps the focus and the selected text in it', async () => {
    const devaim = await launchOnReviewTab();
    await findReviewButton(findReview(devaim, 'Accessibility check'), 'Report').click();
    const viewer = findReviewViewer(devaim);
    await viewer.getByText('No report yet. Run the review first.', { exact: true }).waitFor();
    const report = '# Accessibility\n\nOne finding.\n\n[The run](https://example.com/run)\n';
    writeReport(devaim, 'accessibility-check', report);
    await viewer.getByRole('link', { name: 'The run' }).focus();
    await viewer.getByText('One finding.', { exact: true }).selectText();

    writeReport(devaim, 'accessibility-check', `${report}\nThe agent adds a line.\n`);
    await viewer.getByText('The agent adds a line.', { exact: true }).waitFor();

    const kept = await devaim.page.evaluate(() => [String(document.getSelection()).trim(), document.querySelector(':focus')?.textContent]);
    assert.deepEqual(kept, ['One finding.', 'The run']);
  });

  it('says why the report of a review cannot be read', async () => {
    const devaim = await launchOnReviewTab();
    await answerMainProcessCalls(devaim.app, 'readDevaimFile', [{ error: 'EACCES: permission denied' }]);

    await findReviewButton(findReview(devaim, 'Accessibility check'), 'Report').click();

    await findReviewViewer(devaim).getByRole('alert').filter({ hasText: 'EACCES: permission denied' }).waitFor();
  });

  it('leaves a report that is already open as it is on Report', async () => {
    const devaim = await launchOnReviewTab();
    writeReport(devaim, 'functional-review', '# Report\n\nIt works.\n');
    const review = findReview(devaim, 'Functional review');
    await findReviewButton(review, 'Report').click();
    const viewer = findReviewViewer(devaim);
    await viewer.getByRole('button', { name: 'Edit', exact: true }).click();
    await viewer.getByRole('textbox', { name: 'Functional review report' }).waitFor();

    await findReviewButton(review, 'Report').click();
    await showReviewTabAgain(devaim);

    assert.equal(await viewer.getByRole('textbox', { name: 'Functional review report' }).isVisible(), true);
  });

  it('names each button after its review, and says which one the user opened last', async () => {
    const devaim = await launchOnReviewTab();

    await findReviewButton(findReview(devaim, 'Fresh review'), 'Report').click();

    const list = findReviewList(devaim);
    assert.deepEqual(
      {
        names: await list
          .getByRole('button', { name: /Fresh review$/ })
          .evaluateAll((buttons) => buttons.map((button) => button.ariaLabel)),
        current: await list
          .getByRole('button')
          .evaluateAll((buttons) => buttons.filter((button) => button.ariaCurrent === 'true').map((button) => button.ariaLabel)),
        headings: await list.getByRole('heading', { level: 2 }).allTextContents(),
      },
      {
        names: ['Run: Fresh review', 'Session: Fresh review', 'Report: Fresh review'],
        current: ['Report: Fresh review'],
        headings: ['Functional review', 'Accessibility check', 'Fresh review', 'UI regression hunt'],
      },
    );
  });

  it('leaves the focus to the agent when the project opens on the session of a review', async () => {
    const devaim = await launchOnReviewTab();
    await runReview(devaim, 'Functional review');
    await openSettingsSection(devaim, 'Skills');

    await findSidebarProject(devaim, FEATURE_ISSUE_TITLE).click();
    const agentInput = devaim.page.getByRole('tabpanel', { name: 'Agent' }).getByRole('textbox', { name: 'Terminal input' });
    await waitForFocus(agentInput);
    await new Promise((resolve) => setTimeout(resolve, SCREEN_SETTLES_MS));

    assert.equal(await waitForFocus(agentInput), true);
  });

  it('gives the focus to the session shown when the user clicks the Review tab, open or not', async () => {
    const devaim = await launchOnReviewTab();
    await runReview(devaim, 'Functional review');
    const input = findReviewViewer(devaim).getByRole('textbox', { name: 'Terminal input' });

    await showReviewTabAgain(devaim);
    const isFocusedOnShow = await waitForFocus(input);
    await devaim.page.getByRole('tab', { name: 'Review' }).click();
    const isFocusedOnClick = await waitForFocus(input);

    assert.deepEqual({ isFocusedOnShow, isFocusedOnClick }, { isFocusedOnShow: true, isFocusedOnClick: true });
  });
});

async function createFeatureProject(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
}

async function createFeatureProjectWithSixReviews(devaim: DevaimSession): Promise<void> {
  await openSettingsSection(devaim, 'Skills');
  for (const name of ['security-review', 'performance-review']) {
    await addCoreSkillInSettings(devaim, 'Feature implementation', { name, source: 'repository', usage: 'review' });
    await devaim.page.getByText(name, { exact: true }).waitFor();
  }
  await createFeatureProject(devaim);
}

// The rest of the tests need the four built-in reviews only.
async function launchOnReviewTab(options?: Parameters<typeof launchDevaim>[0]): Promise<DevaimSession> {
  const devaim = await launchDevaim(options);
  after(() => devaim.close());
  await createFeatureProject(devaim);
  await openReviewTab(devaim);
  return devaim;
}

// Leaves the tab, then shows it again: devaim reads the reviews again.
async function showReviewTabAgain(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('tab', { name: 'Changes' }).click();
  await devaim.page.getByRole('tab', { name: 'Review' }).click();
}

function findSession(devaim: DevaimSession): Locator {
  return findReviewViewer(devaim).getByRole('region', { name: 'Terminal output' }).filter({ visible: true });
}

async function runReview(devaim: DevaimSession, name: string): Promise<Locator> {
  const review = findReview(devaim, name);
  await findReviewButton(review, 'Run').click();
  await review.getByText('Running', { exact: true }).waitFor();
  await findSession(devaim).getByText('Looking at the code paths that send the invitations…').waitFor();
  return review;
}

// Types a line, with the focus in the session.
async function typeInSession(devaim: DevaimSession, line: string): Promise<void> {
  await devaim.page.keyboard.type(line);
  await devaim.page.keyboard.press('Enter');
}

// The user leaves OpenCode, with the focus in the session.
async function endSession(devaim: DevaimSession, review: Locator): Promise<void> {
  await devaim.page.keyboard.press('Control+d');
  await review.getByText('Finished', { exact: true }).waitFor();
}

function writeReport(devaim: DevaimSession, reviewId: string, report: string): void {
  const reviewsPath = path.join(devaim.fetchProjectByTitle(FEATURE_ISSUE_TITLE).worktreePath, '.devaim', 'reviews');
  fs.mkdirSync(reviewsPath, { recursive: true });
  fs.writeFileSync(path.join(reviewsPath, `${reviewId}.md`), report);
}

async function openReviewTab(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('tab', { name: 'Review' }).click();
  await findReview(devaim, 'Functional review').waitFor();
}
