import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { countMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';
import { addCoreSkillInSettings, openSettingsSection } from './support/settings-steps.ts';

describe('reviews', () => {
  it('shows the number of reviews and a scrollbar when they do not fit', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithSixReviews(devaim);

    await openReviewTab(devaim);

    await devaim.page.getByText('Reviews (6)', { exact: true }).waitFor();
    const scrollbar = await devaim.page.getByRole('region', { name: /^Reviews/ }).evaluate((list: HTMLElement) => ({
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
    const list = devaim.page.getByRole('region', { name: /^Reviews/ });
    const lastReport = list.getByRole('article').last().getByRole('button', { name: 'Report', exact: true });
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
    const firstReview = devaim.page
      .getByRole('region', { name: /^Reviews/ })
      .getByRole('article')
      .first();
    await firstReview.getByRole('button', { name: 'Run', exact: true }).focus();

    await devaim.page.keyboard.press('Enter');

    await firstReview.getByRole('button', { name: 'Run again', exact: true }).waitFor();
    const isInSession = await devaim.page
      .getByRole('region', { name: 'Review output' })
      .evaluate((viewer) => viewer.contains(document.activeElement));
    assert.equal(isInSession, true);
  });

  it('keeps the session of a review running while its report shows', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFeatureProjectWithSixReviews(devaim);
    await openReviewTab(devaim);
    const firstReview = devaim.page
      .getByRole('region', { name: /^Reviews/ })
      .getByRole('article')
      .first();
    const session = devaim.page.getByRole('region', { name: 'Review output' }).getByRole('region', { name: 'Terminal output' });
    await firstReview.getByRole('button', { name: 'Run', exact: true }).click();
    await firstReview.getByText('Running', { exact: true }).waitFor();
    await session.getByText(/\S/).filter({ visible: true }).first().waitFor();
    const countStops = await countMainProcessCalls(devaim.app, 'stopTerminal');

    await firstReview.getByRole('button', { name: 'Report', exact: true }).click();
    await session.waitFor({ state: 'detached' });
    await firstReview.getByRole('button', { name: 'Session', exact: true }).click();

    await session.getByText(/\S/).filter({ visible: true }).first().waitFor();
    assert.deepEqual(
      { stops: await countStops(), isRunning: await firstReview.getByText('Running', { exact: true }).isVisible() },
      { stops: 0, isRunning: true },
    );
  });
});

async function createFeatureProjectWithSixReviews(devaim: DevaimSession): Promise<void> {
  await openSettingsSection(devaim, 'Skills');
  for (const name of ['security-review', 'performance-review']) {
    await addCoreSkillInSettings(devaim, 'Feature implementation', { name, source: 'repository', usage: 'review' });
    await devaim.page.getByText(name, { exact: true }).waitFor();
  }
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, {
    issueTitle: 'Bulk archive of board cards',
    typeLabel: 'domain.projectTypes.feature.label',
  });
}

async function openReviewTab(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('tab', { name: 'Review' }).click();
  await devaim.page
    .getByRole('region', { name: /^Reviews/ })
    .getByRole('article')
    .nth(5)
    .waitFor();
}
