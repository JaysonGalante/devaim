import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from '#e2e-support/project-steps.ts';
import { addCoreSkillInSettings, openSettingsSection } from '#e2e-support/settings-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

export const scenario: ReviewScenario = {
  issue: 31,
  title: 'The Review tab loses the keyboard focus after Run or Report',
  setup: [
    'devaim starts on demo data. Two review skills are added to Feature implementation, so a feature project has six reviews and the list scrolls.',
  ],
  notes: [],
  launch: {},
  accessibility: { label: 'the Review tab with six reviews', open: openReviewTab, selector: '.review-panel' },
  cases: [
    {
      name: 'Report keeps the focus on its button',
      steps:
        'Create a feature project from the issue #103, open **Review**, move the focus to **Report** of the last review and press Enter.',
      expected: 'The report opens and the focus stays on that **Report** button, so Tab goes on from there.',
      isIssueTest: true,
      async run({ devaim, capture }) {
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
        await openReviewTab(devaim);
        const lastReport = devaim.page
          .locator('.review-row')
          .last()
          .getByRole('button', { name: /^Report(:|$)/ });
        await lastReport.focus();
        await devaim.page.keyboard.press('Enter');
        await devaim.page.getByText('performance-review report').waitFor();
        if (!(await lastReport.evaluate((button) => button === document.activeElement))) throw new Error('The focus left Report.');
        await capture('1-report-keeps-focus', devaim.page.locator('.review-panel'));
      },
    },
    {
      name: 'The list keeps its scroll position',
      steps: 'Look at the list after the report opened.',
      expected: 'The list still shows the last review, where the user was.',
      isIssueTest: true,
      async run({ devaim }) {
        const isScrolled = await devaim.page.locator('.review-list').evaluate((list) => list.scrollTop > 0);
        if (!isScrolled) throw new Error('The list went back to the top.');
      },
    },
    {
      name: 'Run moves the focus to the session, as before',
      steps: 'Move the focus to **Run** of the functional review and press Enter.',
      expected: 'The session opens and takes the focus, so the user can type in it.',
      async run({ devaim, capture }) {
        await devaim.page
          .locator('.review-row')
          .first()
          .getByRole('button', { name: /^Run(:|$)/ })
          .focus();
        await devaim.page.keyboard.press('Enter');
        await devaim.page
          .locator('.review-row')
          .first()
          .getByRole('button', { name: /^Run again(:|$)/ })
          .waitFor();
        const isInSession = await devaim.page.evaluate(() => Boolean(document.activeElement?.closest('.review-viewer')));
        if (!isInSession) throw new Error('The focus is not in the session.');
        await capture('2-run-focuses-session', devaim.page.locator('.review-panel'));
      },
    },
  ],
};

async function openReviewTab(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('tab', { name: 'Review' }).click();
  await devaim.page.locator('.review-row').nth(5).waitFor();
}
