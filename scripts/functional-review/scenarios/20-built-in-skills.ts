import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from '#e2e-support/project-steps.ts';
import { addCoreSkillInSettings, openSettingsSection } from '#e2e-support/settings-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

const BUG_ISSUE = { number: 101, title: 'CSV invite ignores the new users limit' };
const FEATURE_ISSUE = { number: 103, title: 'Bulk unlock of path steps' };
const FUNDAMENTALS = [
  { typeLabel: 'Bug investigation', name: 'investigation-fundamentals', skillId: 'bug-investigation-fundamentals' },
  { typeLabel: 'DRI project', name: 'dri-fundamentals', skillId: 'dri-dri-fundamentals' },
  { typeLabel: 'Feature implementation', name: 'feature-fundamentals', skillId: 'feature-feature-fundamentals' },
];

export const scenario: ReviewScenario = {
  issue: 20,
  title: 'Built-in skills can be turned off, not removed, and devaim ships its fundamentals',
  setup: [
    'devaim starts on demo data. The demo repository holds the four repository skills.',
    'GitHub is the `gh` test double. It serves the `skills/` folder of `JaysonGalante/devaim` from this commit of the repository, so the fundamentals are the real files.',
  ],
  notes: [],
  launch: {},
  accessibility: { label: 'Settings → Skills', open: openSkills, selector: '.settings-section' },
  cases: [
    {
      name: 'The fundamentals are built in and synced from the devaim repository',
      steps: 'Open **Settings → Skills**.',
      expected:
        'Each type starts with its fundamentals skill, marked **Built-in**, **Found**, and synced from `JaysonGalante/devaim`. Every built-in skill has a switch, turned on, and no **Remove**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openSkills(devaim);
        for (const { typeLabel, name } of FUNDAMENTALS) {
          const row = findSkillRow(devaim.page, typeLabel, name);
          await row.getByText('Found', { exact: true }).waitFor();
          await row.getByText(`GitHub: JaysonGalante/devaim, default branch, skills/${name}`).waitFor();
        }
        const builtInRows = await readBuiltInRows(devaim.page);
        const wrongRows = builtInRows.filter((row) => row !== 'built-in: switch on, no Remove');
        if (wrongRows.length > 0 || builtInRows.length !== 8) throw new Error(`The built-in rows are ${builtInRows.join('; ')}.`);
        await capture('1-built-in-skills', devaim.page.locator('.settings-section'));
      },
    },
    {
      name: 'The fundamentals hold methods, with no internal name',
      steps: 'Read the synced `SKILL.md` of each fundamentals skill.',
      expected:
        'Each one is the file of the repository, with its name and description, and names no customer, person, ticket or internal system.',
      isIssueTest: true,
      async run({ devaim }) {
        for (const { name, skillId } of FUNDAMENTALS) {
          const syncedSkill = fs.readFileSync(path.join(devaim.rootPath, 'user-data', 'skills', skillId, 'SKILL.md'), 'utf8');
          const repositorySkill = fs.readFileSync(path.join(process.cwd(), 'skills', name, 'SKILL.md'), 'utf8');
          if (syncedSkill !== repositorySkill) throw new Error(`The synced ${name} differs from the repository.`);
          if (!syncedSkill.startsWith(`---\nname: ${name}\ndescription: `)) throw new Error(`${name} has no name and description.`);
          const internalName = syncedSkill.match(/360|snowflake|datadog|mongo|#\d+/i);
          if (internalName) throw new Error(`${name} names ${internalName[0]}.`);
        }
      },
    },
    {
      name: 'A turned-off skill stays listed and leaves the brief',
      steps: 'Turn off `investigate-bug`, then create a bug investigation from the issue #101 and read `.devaim/brief.md`.',
      expected: '`investigate-bug` stays in the list with its switch off. The brief lists `investigation-fundamentals` only.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openSkills(devaim);
        await devaim.page.getByRole('switch', { name: 'Use the investigate-bug skill' }).click();
        const toggle = devaim.page.getByRole('switch', { name: 'Use the investigate-bug skill' });
        await devaim.page.waitForFunction(() => {
          const element = document.querySelector<HTMLInputElement>('input[aria-label="Use the investigate-bug skill"]');
          return element !== null && !element.checked && !element.disabled;
        });
        if (!(await toggle.isVisible())) throw new Error('The turned-off skill left the list.');
        await capture('2-skill-turned-off', devaim.page.locator('.settings-section .card').first());
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_ISSUE.title, typeLabel: 'domain.projectTypes.bug.label' });
        const brief = readBrief(devaim, BUG_ISSUE.number);
        if (!/- `investigation-fundamentals`: `.*\/skills\/bug-investigation-fundamentals\/SKILL\.md`/.test(brief)) {
          throw new Error('The brief does not list investigation-fundamentals.');
        }
        if (brief.includes('investigate-bug')) throw new Error('The brief still lists investigate-bug.');
      },
    },
    {
      name: 'A feature project has brief skills and review skills',
      steps:
        'Under Feature implementation, add `spec-notes` from the project repository, with **Use as** set to **For the brief**. Create a feature project from the issue #103, read its brief and open **Review**.',
      expected: 'The brief lists `feature-fundamentals` and `spec-notes`. The Review tab lists the four reviews only.',
      isIssueTest: true,
      async run({ devaim }) {
        await openSkills(devaim);
        await addCoreSkillInSettings(devaim, 'Feature implementation', { name: 'spec-notes', source: 'repository', usage: 'brief' });
        await findSkillRow(devaim.page, 'Feature implementation', 'spec-notes').getByText('Used for the brief', { exact: true }).waitFor();
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE.title, typeLabel: 'domain.projectTypes.feature.label' });
        const brief = readBrief(devaim, FEATURE_ISSUE.number);
        for (const expected of [/- `feature-fundamentals`: `/, /- `spec-notes`: not found on this machine/]) {
          if (!expected.test(brief)) throw new Error(`The feature brief does not match ${expected}.`);
        }
        await devaim.page.getByRole('tab', { name: 'Review' }).click();
        await devaim.page.locator('.review-row').nth(3).waitFor();
        const reviewTitles = await devaim.page.locator('.review-row .review-title').allInnerTexts();
        if (reviewTitles.join('|') !== 'Functional review|Accessibility check|Fresh review|UI regression hunt') {
          throw new Error(`The reviews are ${reviewTitles.join(', ')}.`);
        }
      },
    },
    {
      name: 'An added skill can be removed, a built-in one can be turned back on',
      steps: 'In **Settings → Skills**, remove `spec-notes`, then turn `investigate-bug` back on.',
      expected: '`spec-notes` is gone. `investigate-bug` shows **Found** again, and keeps the focus on its switch.',
      isIssueTest: true,
      async run({ devaim }) {
        await openSkills(devaim);
        await findSkillRow(devaim.page, 'Feature implementation', 'spec-notes')
          .getByRole('button', { name: 'Remove the spec-notes skill' })
          .click();
        await findSkillRow(devaim.page, 'Feature implementation', 'spec-notes').waitFor({ state: 'detached' });
        await devaim.page.getByRole('switch', { name: 'Use the investigate-bug skill' }).click();
        await findSkillRow(devaim.page, 'Bug investigation', 'investigate-bug').getByText('Found', { exact: true }).waitFor();
        const focusedLabel = await devaim.page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
        if (focusedLabel !== 'Use the investigate-bug skill') throw new Error(`The focus went to ${focusedLabel}.`);
      },
    },
    {
      name: 'Restore the defaults is gone',
      steps: 'Read the cards of **Settings → Skills**.',
      expected: 'No card offers **Restore the defaults**: turning a built-in skill back on does the same.',
      async run({ devaim }) {
        if ((await devaim.page.getByRole('button', { name: /Restore the defaults/ }).count()) > 0)
          throw new Error('A card still offers Restore the defaults.');
      },
    },
  ],
};

async function openSkills(devaim: DevaimSession): Promise<void> {
  await openSettingsSection(devaim, 'Skills');
  await devaim.page.getByRole('list', { name: 'Skills of Bug investigation' }).waitFor();
}

function findSkillRow(page: Page, typeLabel: string, skillName: string) {
  return page
    .getByRole('list', { name: `Skills of ${typeLabel}` })
    .getByRole('listitem')
    .filter({ has: page.getByText(skillName, { exact: true }) });
}

async function readBuiltInRows(page: Page): Promise<string[]> {
  return page.locator('.skill-row').evaluateAll((rows) =>
    rows
      .filter((row) => row.textContent?.includes('Built-in'))
      .map((row) => {
        const toggle = row.querySelector<HTMLInputElement>('input[role="switch"]');
        const hasRemove = [...row.querySelectorAll('button')].some((button) => button.textContent === 'Remove');
        return `built-in: switch ${toggle ? (toggle.checked ? 'on' : 'off') : 'missing'}, ${hasRemove ? 'Remove' : 'no Remove'}`;
      }),
  );
}

function readBrief(devaim: DevaimSession, issueNumber: number): string {
  return fs.readFileSync(path.join(devaim.fetchProject(issueNumber).worktreePath, '.devaim', 'brief.md'), 'utf8');
}
