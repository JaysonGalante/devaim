import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from '#e2e-support/project-steps.ts';
import { addCoreSkillInSettings, openSettingsSection } from '#e2e-support/settings-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

const BUG_ISSUE = { number: 101, title: 'CSV invite ignores the new users limit' };
const FEATURE_ISSUE = { number: 103, title: 'Bulk unlock of path steps' };

export const scenario: ReviewScenario = {
  issue: 17,
  title: 'Configure the core skills of each project type, and sync skills from GitHub',
  setup: [
    'devaim starts on demo data. The demo repository holds the four repository skills: `investigate-bug`, `functional-review`, `accessibility-check` and `ui-regression-hunt`.',
    'The home folder is empty, so the `fresh-review` plugin skill is not installed.',
    'GitHub is the `gh` test double: it serves `skills/bug-triage` of `acme/skills` at commit `0a1b2c3`, and answers 404 for any other repository.',
  ],
  notes: [
    'The update of a GitHub skill when its folder gets a new commit, and the check every 6 hours, are covered by the integration tests of `manage-core-skills`, not by this review.',
  ],
  launch: {},
  accessibility: { label: 'Settings → Skills', open: openSkills, selector: '.settings-section' },
  cases: [
    {
      name: 'The defaults are the skills used today',
      steps: 'Open **Settings → Skills**.',
      expected:
        'Bug investigation has `investigate-bug`, DRI project has none, and Feature implementation has the four reviews. The repository skills show **Found**, and `fresh-review` shows **Not found**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openSkills(devaim);
        const rows = await readSkillRows(devaim.page);
        const expectedRows = [
          'Bug investigation: investigate-bug Found',
          'Feature implementation: functional-review Found',
          'Feature implementation: accessibility-check Found',
          'Feature implementation: fresh-review Not found',
          'Feature implementation: ui-regression-hunt Found',
        ];
        if (rows.join('|') !== expectedRows.join('|')) throw new Error(`The skills are ${rows.join('; ')}.`);
        await findTypeCard(devaim.page, 'DRI project').getByText('No skill yet.').waitFor();
        await capture('1-default-skills', devaim.page.locator('.settings-section:visible'));
      },
    },
    {
      name: 'Add a skill from a GitHub folder',
      steps:
        'Under Bug investigation, open **Add a skill** and add `bug-triage` from **A GitHub repository**: `acme/skills`, folder `skills/bug-triage`, with an empty branch.',
      expected: 'The skill shows **Found**, its source on the default branch, and **Commit 0a1b2c3, checked just now**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await addCoreSkillInSettings(devaim, 'Bug investigation', {
          name: 'bug-triage',
          source: 'github',
          repo: 'acme/skills',
          folder: 'skills/bug-triage',
        });
        const row = findSkillRow(devaim.page, 'Bug investigation', 'bug-triage');
        await row.getByText('GitHub: acme/skills, default branch, skills/bug-triage').waitFor();
        await row.getByText('Commit 0a1b2c3, checked just now').waitFor();
        await row.getByText('Found', { exact: true }).waitFor();
        await capture('2-github-skill-added', devaim.page.locator('.settings-section:visible .card').first());
      },
    },
    {
      name: 'A GitHub folder that cannot be read is kept, with its error',
      steps: 'Under DRI project, add `spec-audit` from `acme/private-skills`, folder `skills/spec-audit`.',
      expected: 'The skill is listed as **Not found**, with **Last check failed** and the GitHub error.',
      isIssueTest: true,
      async run({ devaim }) {
        await addCoreSkillInSettings(devaim, 'DRI project', {
          name: 'spec-audit',
          source: 'github',
          repo: 'acme/private-skills',
          folder: 'skills/spec-audit',
        });
        const row = findSkillRow(devaim.page, 'DRI project', 'spec-audit');
        await row.getByText(/^Last check failed: .*Not Found/).waitFor();
        await row.getByText('Not found', { exact: true }).waitFor();
      },
    },
    {
      name: 'A wrong name is refused with a message',
      steps: 'Under DRI project, add a skill named `Spec Audit`.',
      expected: 'The form says that a skill name uses lowercase letters, digits and dashes. Nothing is added.',
      async run({ devaim }) {
        await addCoreSkillInSettings(devaim, 'DRI project', { name: 'Spec Audit', source: 'repository' });
        await findSkillRow(devaim.page, 'DRI project', 'spec-audit').waitFor();
        await findTypeCard(devaim.page, 'DRI project')
          .getByRole('alert')
          .getByText('A skill name uses lowercase letters, digits and dashes, like investigate-bug.')
          .waitFor();
      },
    },
    {
      name: 'The bug brief lists the skills, and the missing ones',
      steps:
        'Under Bug investigation, add `bug-checklist` from the project repository, which does not hold it. Create a bug investigation from the issue #101, then read `.devaim/brief.md`.',
      expected:
        'The brief asks to investigate with the skills below, without posting. It lists `investigate-bug` and `bug-triage` with their paths, and says `bug-checklist` is not found.',
      isIssueTest: true,
      async run({ devaim }) {
        await addCoreSkillInSettings(devaim, 'Bug investigation', { name: 'bug-checklist', source: 'repository' });
        await findSkillRow(devaim.page, 'Bug investigation', 'bug-checklist').waitFor();
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
        const brief = readBrief(devaim, BUG_ISSUE.number);
        for (const expected of [
          /with the method of the skills listed under Skills, but skip the steps that post: do not post anything on GitHub or Trello/,
          /- `investigate-bug`: `.*\/\.claude\/skills\/investigate-bug\/SKILL\.md`/,
          /- `bug-triage`: `.*\/skills\/bug-bug-triage\/SKILL\.md`/,
          /- `bug-checklist`: not found on this machine\. Do without it\./,
        ]) {
          if (!expected.test(brief)) throw new Error(`The brief does not match ${expected}.`);
        }
      },
    },
    {
      name: 'The Review tab follows the feature skills, a name with digits included',
      steps:
        'Create a feature project from the issue #103 and open its **Review** tab. Then, under Feature implementation in **Settings → Skills**, add `a11y-check` from `acme/skills` and `security-review` from the project repository, and go back to the tab.',
      expected:
        'The tab now lists six reviews. `a11y-check` can run, and its session starts. `fresh-review` and `security-review` say the skill is not found and point to **Settings → Skills**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE.title, typeLabel: 'domain.projectTypes.feature.label' });
        await devaim.page.getByRole('tab', { name: 'Review' }).click();
        await devaim.page.locator('.review-row').nth(3).waitFor();
        await openSkills(devaim);
        await addCoreSkillInSettings(devaim, 'Feature implementation', {
          name: 'a11y-check',
          source: 'github',
          repo: 'acme/skills',
          folder: 'skills/bug-triage',
        });
        await findSkillRow(devaim.page, 'Feature implementation', 'a11y-check').getByText('Found', { exact: true }).waitFor();
        await addCoreSkillInSettings(devaim, 'Feature implementation', { name: 'security-review', source: 'repository' });
        await findSkillRow(devaim.page, 'Feature implementation', 'security-review').waitFor();
        await devaim.page.getByRole('navigation', { name: 'Projects' }).getByText(FEATURE_ISSUE.title).click();
        await devaim.page.getByRole('tab', { name: 'Review' }).click();
        await devaim.page.locator('.review-row').nth(5).waitFor();
        const rows = await readReviewRows(devaim.page);
        const expectedRows = [
          'Functional review: can run',
          'Accessibility check: can run',
          'Fresh review: cannot run',
          'UI regression hunt: can run',
          'a11y-check: can run',
          'security-review: cannot run',
        ];
        if (rows.join('|') !== expectedRows.join('|')) throw new Error(`The reviews are ${rows.join('; ')}.`);
        await devaim.page
          .locator('.review-row')
          .filter({ hasText: 'security-review' })
          .getByText('The skill is not found on this machine. Check it in Settings → Skills.')
          .waitFor();
        await capture('3-feature-reviews', devaim.page.locator('.review-panel'));
        await devaim.page
          .locator('.review-row')
          .filter({ hasText: 'a11y-check' })
          .getByRole('button', { name: 'Run', exact: true })
          .click();
        await devaim.page.locator('.review-row').filter({ hasText: 'a11y-check' }).getByText('Running', { exact: true }).waitFor();
      },
    },
    {
      name: 'Remove the added skills',
      steps: 'In **Settings → Skills**, remove `bug-triage`, then remove `a11y-check` and `security-review` from Feature implementation.',
      expected:
        'The focus moves to the next skill. Bug investigation keeps `investigate-bug` and `bug-checklist`. Feature implementation is back to its four reviews.',
      isIssueTest: true,
      async run({ devaim }) {
        await openSkills(devaim);
        await findSkillRow(devaim.page, 'Bug investigation', 'bug-triage')
          .getByRole('button', { name: 'Remove the bug-triage skill' })
          .click();
        await findSkillRow(devaim.page, 'Bug investigation', 'bug-triage').waitFor({ state: 'detached' });
        const focusedLabel = await devaim.page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
        if (focusedLabel !== 'Remove the bug-checklist skill') throw new Error(`The focus went to ${focusedLabel}.`);
        await findSkillRow(devaim.page, 'Feature implementation', 'security-review')
          .getByRole('button', { name: 'Remove the security-review skill' })
          .click();
        await findSkillRow(devaim.page, 'Feature implementation', 'a11y-check')
          .getByRole('button', { name: 'Remove the a11y-check skill' })
          .click();
        await findSkillRow(devaim.page, 'Feature implementation', 'security-review').waitFor({ state: 'detached' });
        const rows = await readSkillRows(devaim.page);
        const expectedRows = [
          'Bug investigation: investigate-bug Found',
          'Bug investigation: bug-checklist Not found',
          'DRI project: spec-audit Not found',
          'Feature implementation: functional-review Found',
          'Feature implementation: accessibility-check Found',
          'Feature implementation: fresh-review Not found',
          'Feature implementation: ui-regression-hunt Found',
        ];
        if (rows.join('|') !== expectedRows.join('|')) throw new Error(`The skills are ${rows.join('; ')}.`);
      },
    },
    {
      name: 'Sync now says which checks failed',
      steps: 'Click **Sync now**.',
      expected:
        'The status says the check failed for 1 of the skills from GitHub: `spec-audit`, which shows the time of its check and its error.',
      isIssueTest: true,
      async run({ devaim }) {
        await devaim.page.getByRole('button', { name: 'Sync now' }).click();
        await devaim.page.getByRole('status').getByText('The check failed for 1 of the skills from GitHub.').waitFor();
        const row = findSkillRow(devaim.page, 'DRI project', 'spec-audit');
        await row.getByText('Checked just now').waitFor();
        await row.getByText(/^Last check failed: .*Not Found/).waitFor();
      },
    },
  ],
};

async function openSkills(devaim: DevaimSession): Promise<void> {
  await openSettingsSection(devaim, 'Skills');
  await devaim.page.getByRole('list', { name: 'Skills of Bug investigation' }).waitFor();
}

function findTypeCard(page: Page, typeLabel: string) {
  return page.locator('.settings-section:visible .card').filter({ has: page.getByRole('heading', { name: typeLabel, exact: true }) });
}

function findSkillRow(page: Page, typeLabel: string, skillName: string) {
  return page
    .getByRole('list', { name: `Skills of ${typeLabel}` })
    .getByRole('listitem')
    .filter({ has: page.getByText(skillName, { exact: true }) });
}

async function readSkillRows(page: Page): Promise<string[]> {
  return page.locator('.skill-list').evaluateAll((lists) =>
    lists.flatMap((list) =>
      [...list.querySelectorAll('.skill-row')].map((row) => {
        const typeLabel = list.getAttribute('aria-label')?.replace(/^Skills of /, '');
        return `${typeLabel}: ${row.querySelector('.skill-name')?.textContent} ${row.querySelector('.pill')?.textContent}`;
      }),
    ),
  );
}

async function readReviewRows(page: Page): Promise<string[]> {
  return page.locator('.review-row').evaluateAll((elements) =>
    elements.map((element) => {
      const run = [...element.querySelectorAll('button')].find((button) => /^Run/.test(button.textContent ?? ''));
      return `${element.querySelector('.review-title')?.textContent}: ${run?.disabled ? 'cannot run' : 'can run'}`;
    }),
  );
}

function readBrief(devaim: DevaimSession, issueNumber: number): string {
  return fs.readFileSync(path.join(devaim.fetchProject(issueNumber).worktreePath, '.devaim', 'brief.md'), 'utf8');
}
