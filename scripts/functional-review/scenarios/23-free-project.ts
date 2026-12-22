import fs from 'node:fs';
import path from 'node:path';
import type { DevaimSession } from '#e2e-support/launch-devaim.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from '#e2e-support/project-steps.ts';
import { addCoreSkillInSettings, openSettingsSection } from '#e2e-support/settings-steps.ts';
import { runGit } from '#test-support/temporary.ts';
import type { ReviewScenario } from '../review-kit.ts';

const FEATURE_ISSUE = { number: 103, title: 'Bulk archive of board cards' };
const SPIKE = { title: 'Spike on the cache of the board stats', branch: 'dev-spike-cache-board-stats' };
const OTHER_TYPE_LABELS = ['Bug investigation', 'DRI project', 'Feature implementation'];

export const scenario: ReviewScenario = {
  issue: 23,
  title: 'Add a free project type for any other work',
  setup: [
    'devaim starts on demo data. The issue #103 is assigned to the user, and the base branch is `dev`.',
    'The agent is the `opencode` test double, so the review reads the brief in `.devaim/brief.md`, not in a real conversation.',
  ],
  notes: [],
  launch: {},
  accessibility: { label: 'the New project dialog, started from a title only', open: openTitleOnlyDialog, selector: '.dialog' },
  cases: [
    {
      name: 'A free project starts from an issue, in its own worktree',
      steps:
        'Open **New project**, click the issue #103 under **Assigned to you**, choose **Free project**, then click **Create project**.',
      expected:
        'devaim creates a worktree on `dev-103-bulk-archive-board-cards`. The sidebar reads **Free project · #103**. The tabs are **Issue**, **Changes** and **Git tree**, with **Agent** and **Shell** on the right.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await startNewProject(devaim);
        await createProjectFromAssignedIssue(devaim, { issueTitle: FEATURE_ISSUE.title, typeLabel: 'domain.projectTypes.free.label' });
        await findSidebarProject(devaim, FEATURE_ISSUE.title).getByText('Free project · #103').waitFor();
        if (!runGit(devaim.repoPath, 'worktree', 'list').includes('dev-103-bulk-archive-board-cards')) {
          throw new Error('No worktree on dev-103-bulk-archive-board-cards.');
        }
        await expectTabs(devaim, 'Documents', 'Issue, Changes, Git tree');
        await expectTabs(devaim, 'Terminals', 'Agent, Shell');
        await capture('1-free-project-from-issue');
      },
    },
    {
      name: 'A free project starts from a title only',
      steps: `Open **New project**, choose **A title only**, then type \`${SPIKE.title}\`.`,
      expected:
        'The issue fields hide and a **Title** field shows. **Free project** is chosen. The other kinds are disabled, with the hint **The other kinds need an issue or a card.** No preview card repeats the title: the field says **No issue: the agent starts from the title.** The branch is `dev-spike-cache-board-stats`.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openTitleOnlyDialog(devaim);
        const dialog = devaim.page.getByRole('dialog');
        if (await dialog.getByLabel('GitHub issue or Trello card').isVisible()) throw new Error('The issue field is still visible.');
        if (!(await dialog.getByRole('radio', { name: /^Free project/ }).isChecked())) throw new Error('Free project is not chosen.');
        for (const label of OTHER_TYPE_LABELS) {
          if (!(await dialog.getByRole('radio', { name: new RegExp(`^${label}`) }).isDisabled())) throw new Error(`${label} is enabled.`);
        }
        const typeGroupDescription = await dialog
          .getByRole('group', { name: 'What kind of project is it?' })
          .evaluate((group) => document.getElementById(group.getAttribute('aria-describedby') ?? '')?.textContent);
        if (typeGroupDescription !== 'The other kinds need an issue or a card.') {
          throw new Error(`The kinds are described by ${typeGroupDescription}.`);
        }
        if (await dialog.locator('.issue-preview').isVisible()) throw new Error('A preview card shows for a title only.');
        const titleDescription = await dialog
          .getByLabel('Title', { exact: true })
          .evaluate((input) => document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent);
        if (titleDescription !== 'No issue: the agent starts from the title.')
          throw new Error(`The title is described by ${titleDescription}.`);
        await capture('2-title-only-dialog', dialog);
      },
    },
    {
      name: 'A title with no letter or digit cannot use the base branch',
      steps: 'Replace the title with `!!!`.',
      expected: 'The branch falls back to `dev`. **Pick a branch other than dev.** shows under it, and **Create project** is disabled.',
      async run({ devaim }) {
        const dialog = devaim.page.getByRole('dialog');
        await dialog.getByLabel('Title', { exact: true }).fill('!!!');
        await waitForBranch(devaim, 'dev');
        const branchDescription = await dialog
          .getByLabel('Branch', { exact: true })
          .evaluate((input) => document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent);
        if (branchDescription !== 'Pick a branch other than dev.') throw new Error(`The branch is described by ${branchDescription}.`);
        await dialog.getByText('Pick a branch other than dev.').waitFor();
        if (!(await dialog.getByRole('button', { name: 'Create project' }).isDisabled())) throw new Error('Create project is enabled.');
      },
    },
    {
      name: 'The free project of a title has the generic tabs and no issue link',
      steps: `Type \`${SPIKE.title}\` again and click **Create project**.`,
      expected:
        'The project opens with **Changes** and **Git tree**, and **Agent** and **Shell** on the right: no **Issue** tab. The header reads **No issue** as plain text, not a link, and the sidebar reads **Free project · No issue**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const dialog = devaim.page.getByRole('dialog');
        await dialog.getByLabel('Title', { exact: true }).fill(SPIKE.title);
        await waitForBranch(devaim, SPIKE.branch);
        await dialog.getByRole('button', { name: 'Create project' }).click();
        await dialog.waitFor({ state: 'detached' });
        await findSidebarProject(devaim, SPIKE.title).getByText('Free project · No issue').waitFor();
        await expectTabs(devaim, 'Documents', 'Changes, Git tree');
        await expectTabs(devaim, 'Terminals', 'Agent, Shell');
        const header = devaim.page.locator('.project-workspace:not([hidden]) .workspace-meta');
        await header.getByText('No issue', { exact: true }).waitFor();
        if ((await header.getByRole('button', { name: /No issue/ }).count()) > 0) throw new Error('No issue is a link.');
        await capture('3-title-only-workspace');
      },
    },
    {
      name: 'The brief gives the context and asks the agent what I want',
      steps: 'Read `.devaim/brief.md` of both free projects.',
      expected:
        'Both briefs say there is no fixed method, ask the agent to ask me what I want before it changes anything, one question at a time, and forbid posting on GitHub or Trello. The brief of #103 has its **Issue:** link and points to `.devaim/issue.md`. The brief of the title has neither, and asks the agent to read the code the title is about.',
      isIssueTest: true,
      async run({ devaim }) {
        const issueBrief = readBrief(devaim.fetchProject(FEATURE_ISSUE.number).worktreePath);
        const titleBrief = readBrief(devaim.fetchProjectByTitle(SPIKE.title).worktreePath);
        const sharedLines = [
          'This project has no fixed method: I tell you what I want.',
          '2. Before you change anything, ask me what I want. Ask one question at a time.',
          '4. Do not post anything on GitHub or Trello.',
        ];
        for (const [name, brief] of [
          ['#103', issueBrief],
          ['the title', titleBrief],
        ] as const) {
          const missingLine = sharedLines.find((line) => !brief.includes(line));
          if (missingLine) throw new Error(`The brief of ${name} misses "${missingLine}".`);
          if (brief.includes('status.json')) throw new Error(`The brief of ${name} asks for a status file.`);
        }
        if (!issueBrief.includes('Issue: https://github.com/acme/demo/issues/103') || !issueBrief.includes('.devaim/issue.md')) {
          throw new Error('The brief of #103 does not point to its issue.');
        }
        if (/^Issue:/m.test(titleBrief) || titleBrief.includes('issue.md')) throw new Error('The brief of the title points to an issue.');
        if (!titleBrief.includes('1. Read the code that the title is about.'))
          throw new Error('The brief of the title does not ask to read the code.');
      },
    },
    {
      name: 'Free projects have their own skills in Settings → Skills',
      steps: 'Open **Settings → Skills**, then add `spike-notes` from the project repository under **Free project**.',
      expected:
        'A **Free project** card follows the three others, with **The brief asks the agent to use the skills turned on.** and **No skill yet.** Its form has no **Use as** choice. The added skill shows in the card.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await openSettingsSection(devaim, 'Skills');
        await devaim.page.getByRole('list', { name: 'Skills of Bug investigation' }).waitFor();
        const cardTitles = await devaim.page.locator('.settings-section:visible .card .card-title').allInnerTexts();
        if (cardTitles.join(', ') !== 'Bug investigation, DRI project, Feature implementation, Free project') {
          throw new Error(`The cards are ${cardTitles.join(', ')}.`);
        }
        const card = devaim.page.locator('.settings-section:visible .card').filter({ hasText: 'Free project' });
        await card.getByText('The brief asks the agent to use the skills turned on.').waitFor();
        await card.getByText('No skill yet.').waitFor();
        await addCoreSkillInSettings(devaim, 'Free project', { name: 'spike-notes', source: 'repository' });
        await devaim.page.getByRole('list', { name: 'Skills of Free project' }).getByText('spike-notes', { exact: true }).waitFor();
        if ((await card.getByLabel('Use as').count()) > 0) throw new Error('The free project form offers Use as.');
        await capture('4-free-project-skills', card);
      },
    },
    {
      name: 'The help has a Free project page, in English and French',
      steps: 'Open **Help → Free project**, then read `docs/help/fr/free-project.md`.',
      expected:
        'The page has a walkthrough, a section for each tab (**Issue**, **Changes**, **Git tree**) and **Good to know**, with the picture of the dialog. The French page has the same sections.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Help', exact: true }).click();
        await devaim.page
          .getByRole('navigation', { name: 'Help pages' })
          .getByRole('button', { name: 'Free project', exact: true })
          .click();
        const article = devaim.page.getByRole('region', { name: 'Free project' }).locator('article:visible');
        await article.getByRole('heading', { name: 'Free project', level: 1 }).waitFor();
        const sections = await article.locator('h2').allInnerTexts();
        if (sections.join('|') !== 'Walkthrough: from a title to the work|Issue|Changes|Git tree|Good to know') {
          throw new Error(`The sections are ${sections.join(', ')}.`);
        }
        const imageWidth = await article.locator('img').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth);
        if (!imageWidth) throw new Error('The picture of the dialog does not load.');
        const frenchPage = fs.readFileSync(path.join(process.cwd(), 'docs', 'help', 'fr', 'free-project.md'), 'utf8');
        const frenchSections = [...frenchPage.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
        if (
          !frenchPage.startsWith('# Projet libre\n') ||
          frenchSections.join('|') !== `Pas à pas : d'un titre au travail|Ticket|Modifications|Arbre Git|Bon à savoir`
        ) {
          throw new Error(`The French sections are ${frenchSections.join(', ')}.`);
        }
        await capture('5-help-page');
      },
    },
  ],
};

async function openTitleOnlyDialog(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  const dialog = devaim.page.getByRole('dialog');
  await dialog.getByLabel('A title only').check();
  await dialog.getByLabel('Title', { exact: true }).fill(SPIKE.title);
  await waitForBranch(devaim, SPIKE.branch);
}

async function waitForBranch(devaim: DevaimSession, branch: string): Promise<void> {
  await devaim.page.waitForFunction(
    (expectedBranch) => document.querySelector<HTMLInputElement>('#project-branch')?.value === expectedBranch,
    branch,
  );
}

async function expectTabs(devaim: DevaimSession, groupLabel: string, expectedTabs: string): Promise<void> {
  const tabList = devaim.page.getByRole('tablist', { name: groupLabel });
  await tabList.getByRole('tab').first().waitFor();
  const tabs = (await tabList.getByRole('tab').allInnerTexts()).join(', ');
  if (tabs !== expectedTabs) throw new Error(`The ${groupLabel} tabs are ${tabs}.`);
}

function readBrief(worktreePath: string): string {
  return fs.readFileSync(path.join(worktreePath, '.devaim', 'brief.md'), 'utf8');
}
