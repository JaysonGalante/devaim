import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from '#e2e-support/project-steps.ts';
import { addCoreSkillInSettings, openSettingsSection } from '#e2e-support/settings-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

const FEATURE_ISSUE_TITLE = 'Bulk archive of board cards';

export const scenario: ReviewScenario = {
  issue: 19,
  title: 'The Review tab hides the reviews beyond the fourth',
  setup: [
    'devaim starts on demo data. Two review skills are added to Feature implementation, so a feature project has six reviews.',
    'The window keeps its usual size, so the six reviews do not fit in the list.',
  ],
  notes: [],
  launch: {},
  accessibility: { label: 'the Review tab with six reviews', open: openReviewTab, selector: '.review-panel' },
  cases: [
    {
      name: 'The tab says how many reviews it holds',
      steps:
        'Add `security-review` and `performance-review` as review skills, create a feature project from the issue #103 and open **Review**.',
      expected: 'The title reads **Reviews (6)**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openSettingsSection(devaim, 'Skills');
        for (const name of ['security-review', 'performance-review']) {
          await addCoreSkillInSettings(devaim, 'Feature implementation', { name, source: 'repository', usage: 'review' });
          await devaim.page.getByText(name, { exact: true }).waitFor();
        }
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE_TITLE, typeLabel: 'domain.projectTypes.feature.label' });
        await openReviewTab(devaim);
        await devaim.page.getByText('Reviews (6)', { exact: true }).waitFor();
        await capture('1-six-reviews', devaim.page.locator('.review-panel'));
      },
    },
    {
      name: 'A visible scrollbar shows that more reviews follow',
      steps: 'Look at the review list without scrolling.',
      expected:
        'A scrollbar stays visible next to the list, even with the macOS overlay scrollbars. Its target is 24 px wide, so a click on it does not grab the pane divider.',
      isIssueTest: true,
      async run({ devaim }) {
        const scrollbar = await devaim.page.locator('.review-list').evaluate((list: HTMLElement) => ({
          overflows: list.scrollHeight > list.clientHeight,
          width: list.offsetWidth - list.clientWidth,
        }));
        if (!scrollbar.overflows || scrollbar.width === 0)
          throw new Error(`The list overflows: ${scrollbar.overflows}, scrollbar width: ${scrollbar.width}.`);
      },
    },
    {
      name: 'The keyboard reaches the last review',
      steps: 'Press Tab from the first **Report** until the focus reaches the last review, `performance-review`.',
      expected: 'The list scrolls to show it. It says its skill is not found, with **Run** disabled, like the other missing skills.',
      async run({ devaim, capture }) {
        const rows = devaim.page.locator('.review-row');
        const lastReport = rows.last().getByRole('button', { name: /^Report(:|$)/ });
        await rows
          .first()
          .getByRole('button', { name: /^Report(:|$)/ })
          .focus();
        for (let presses = 0; presses < 20 && !(await lastReport.evaluate((button) => button === document.activeElement)); presses++) {
          await devaim.page.keyboard.press('Tab');
        }
        if (!(await lastReport.evaluate((button) => button === document.activeElement)))
          throw new Error('Tab never reached the last review.');
        await rows.last().getByText('The skill is not found on this machine. Check it in Settings → Skills.').waitFor();
        if (
          !(await rows
            .last()
            .getByRole('button', { name: /^Run(:|$)/ })
            .isDisabled())
        )
          throw new Error('Run is enabled for a missing skill.');
        await capture('2-last-review', devaim.page.locator('.review-panel'));
      },
    },
  ],
};

async function openReviewTab(devaim: DevaimSession): Promise<void> {
  await devaim.page.getByRole('tab', { name: 'Review' }).click();
  await devaim.page.locator('.review-row').first().waitFor();
}
