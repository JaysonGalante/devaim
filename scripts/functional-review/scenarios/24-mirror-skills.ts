import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright';
import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { openSettingsSection } from '#e2e-support/settings-steps.ts';
import type { ReviewScenario } from '../review-kit.ts';

const PLATFORM_SKILLS = [
  { typeLabel: 'Bug investigation', name: 'investigate-bug' },
  { typeLabel: 'Feature implementation', name: 'functional-review' },
  { typeLabel: 'Feature implementation', name: 'accessibility-check' },
  { typeLabel: 'Feature implementation', name: 'ui-regression-hunt' },
];
const MIRROR_DIRECTORY = path.join(process.cwd(), 'skills', 'mirrored');

export const scenario: ReviewScenario = {
  issue: 24,
  title: 'Mirror the built-in skills and update them once a day with a pull request',
  setup: [
    'devaim starts on demo data. The demo repository holds the four platform skills in `.claude/skills/`.',
    'The daily workflow runs on GitHub, not here: it is checked by running it once after the merge.',
  ],
  notes: [],
  launch: {},
  accessibility: { label: 'Settings → Skills', open: openSkills, selector: '.settings-section' },
  cases: [
    {
      name: 'Each mirror names its origin and the commit copied',
      steps: 'Read `skills/mirrored/mirrored-skills.json` and the mirrored folders.',
      expected: 'The five skills each have their repository, branch, folder and commit, and a folder with their `SKILL.md`.',
      isIssueTest: true,
      async run() {
        const manifest = JSON.parse(fs.readFileSync(path.join(MIRROR_DIRECTORY, 'mirrored-skills.json'), 'utf8')) as Array<
          Record<string, string | null>
        >;
        const incomplete = manifest.filter(
          ({ name, repo, ref, folder, commit }) =>
            !repo || !ref || !folder || !commit || !fs.existsSync(path.join(MIRROR_DIRECTORY, String(name), 'SKILL.md')),
        );
        if (manifest.length !== 5 || incomplete.length > 0) {
          throw new Error(`The manifest has ${manifest.length} skills, ${incomplete.length} incomplete.`);
        }
      },
    },
    {
      name: 'devaim still reads the platform skills from the project repository',
      steps: 'Open **Settings → Skills**.',
      expected:
        '`investigate-bug`, `functional-review`, `accessibility-check` and `ui-regression-hunt` come from the project repository and are **Found**, as before.',
      async run({ devaim, capture }) {
        await openSkills(devaim);
        for (const { typeLabel, name } of PLATFORM_SKILLS) {
          const row = findSkillRow(devaim.page, typeLabel, name);
          await row.getByText('Found', { exact: true }).waitFor();
          await row.getByText(`The project's repository: .claude/skills/${name}`).waitFor();
        }
        await capture('1-platform-skills', devaim.page.locator('.settings-section'));
      },
    },
    {
      name: 'The app does not ship the copies',
      steps: 'Read the files that electron-builder packs.',
      expected: '`skills/mirrored/` is left out of the app.',
      async run() {
        const { build } = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as { build: { files: string[] } };
        if (!build.files.includes('!skills/mirrored/**')) throw new Error(`The app packs ${build.files.join(', ')}.`);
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
