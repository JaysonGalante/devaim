import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Locator } from 'playwright';
import {
  type DevaimSession,
  answerNextConfirmation,
  holdNextConfirmation,
  listShownConfirmations,
  releaseConfirmation,
} from '#e2e-support/launch-devaim.ts';
import { listProcessTree } from '#e2e-support/process-tree.ts';
import {
  createFolder,
  createProjectFromAssignedIssue,
  createProjectFromTitle,
  findSidebarFolder,
  findSidebarFolderGroup,
  findSidebarProject,
  openRowMenu,
} from '#e2e-support/project-steps.ts';
import type { Project } from '#shared/contract';
import type { MessageKey } from '#shared/i18n/text.ts';
import { runGit } from '#test-support/temporary.ts';
import type { ReviewScenario } from '../review-kit.ts';

const BUG_ISSUE = { number: 101, title: 'CSV import ignores the row limit' };
const REMINDERS_ISSUE = { number: 102, title: 'Weekly reminders by team lead' };
const FEATURE_ISSUE = { number: 103, title: 'Bulk archive of board cards' };
const SPIKE_TITLE = 'Spike on the cache layer';
const POLL_MS = 200;
const POLL_ATTEMPTS = 50;
const LOCK_REASON = 'on a USB drive';
const pathsSquad: { projects: Project[] } = { projects: [] };

export const scenario: ReviewScenario = {
  issue: 72,
  title: 'Delete a folder with everything inside',
  setup: [
    'devaim starts on demo data. The issues #101, #102 and #103 are assigned to the user, and the base branch is `dev`.',
    'The agent is the `opencode` test double: it keeps running in the worktree, like the real agent.',
    'The confirmation is the macOS dialog, as for **Delete project**. Playwright cannot capture a system dialog, so the review records its text and answers it, and the screenshots show the menu that opens it and the sidebar after.',
    'A project that cannot be deleted is made with `git worktree lock`: Git then refuses to remove its worktree.',
  ],
  notes: [],
  launch: {},
  accessibility: {
    label: 'the dialog that says which project was not deleted',
    open: openFailureDialog,
    selector: '.dialog',
  },
  cases: [
    {
      name: 'The confirmation names the folder, counts what it deletes and says that the branches stay',
      steps: `Create the folder \`Boards squad\` with bug investigations from #101 and #102, and its subfolder \`Bugs\` with the free project \`${SPIKE_TITLE}\`. Click **⋯** of \`Boards squad\`, then **Delete folder**, and cancel.`,
      expected:
        'The dialog asks **Delete the folder "Boards squad" and everything inside?** It reads **This deletes 3 projects: their worktree folders are deleted, and their branches stay in the repository.** and **It also deletes 1 subfolder.** Its buttons are **Delete folder** and **Cancel**: moving the projects up one level is not offered.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await buildBoardsSquad(devaim);
        pathsSquad.projects = [
          devaim.fetchProject(BUG_ISSUE.number),
          devaim.fetchProject(REMINDERS_ISSUE.number),
          devaim.fetchProjectByTitle(SPIKE_TITLE),
        ];
        await openFolderMenu(devaim, 'Boards squad');
        await capture('1-folder-menu');
        await answerNextConfirmation(devaim.app, false);
        await devaim.page.getByRole('menuitem', { name: 'Delete folder' }).click();
        await expectConfirmation(devaim, {
          message: 'Delete the folder "Boards squad" and everything inside?',
          detail:
            'This deletes 3 projects: their worktree folders are deleted, and their branches stay in the repository.\n\nIt also deletes 1 subfolder.',
        });
      },
    },
    {
      name: 'Cancel deletes nothing',
      steps: 'Read the sidebar and the worktrees after the cancel.',
      expected: 'The folder, its subfolder and the three projects are still in the sidebar, and their worktree folders are still on disk.',
      async run({ devaim, capture }) {
        for (const title of [BUG_ISSUE.title, REMINDERS_ISSUE.title, SPIKE_TITLE]) await findSidebarProject(devaim, title).waitFor();
        await findSidebarFolder(devaim, 'Bugs').waitFor();
        const missingWorktree = pathsSquad.projects.find((project) => !fs.existsSync(project.worktreePath));
        if (missingWorktree) throw new Error(`The worktree of ${missingWorktree.issue.title} is gone.`);
        await capture('2-sidebar-after-cancel', devaim.page.locator('.sidebar'));
      },
    },
    {
      name: 'The confirmation lists the projects whose uncommitted changes are lost',
      steps: `Change \`src/invite.ts\` in the worktree of #101, add two files to the worktree of \`${SPIKE_TITLE}\`, then **Delete folder** again and cancel.`,
      expected: `After the counts, the dialog reads **These projects have uncommitted changes, which will be lost:**, then \`${SPIKE_TITLE} (2 changes)\` and \`${BUG_ISSUE.title} (1 change)\`, the deepest folder first. Its confirm button reads **Delete and lose the changes**.`,
      isIssueTest: true,
      async run({ devaim }) {
        fs.appendFileSync(path.join(devaim.fetchProject(BUG_ISSUE.number).worktreePath, 'src', 'invite.ts'), '// draft\n');
        const spikeWorktree = devaim.fetchProjectByTitle(SPIKE_TITLE).worktreePath;
        for (const fileName of ['notes.md', 'cache.md']) fs.writeFileSync(path.join(spikeWorktree, fileName), 'draft\n');
        await answerNextConfirmation(devaim.app, false);
        await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');
        await expectConfirmation(devaim, {
          message: 'Delete the folder "Boards squad" and everything inside?',
          detail: [
            'This deletes 3 projects: their worktree folders are deleted, and their branches stay in the repository.',
            'It also deletes 1 subfolder.',
            'These projects have uncommitted changes, which will be lost:',
            `${SPIKE_TITLE} (2 changes)\n${BUG_ISSUE.title} (1 change)`,
          ].join('\n\n'),
          confirmLabel: 'Delete and lose the changes',
        });
      },
    },
    {
      name: 'Delete folder deletes the folder and everything inside, each project as Delete project does',
      steps: 'Open the Shell tab of the open project, then **Delete folder** on `Boards squad` and confirm.',
      expected:
        'Until the deletion ends, `Boards squad` reads **Deleting…** and its menu and the projects inside are disabled. Then the folder, its subfolder and the three projects leave the sidebar, and the open project closes. Their three worktree folders are deleted, the uncommitted ones included. `git branch --list` in the repository still lists their three branches.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        const { projects } = pathsSquad;
        await devaim.page.getByRole('tab', { name: 'Shell', exact: true }).click();
        await waitForProcessCount(devaim, projects, (count) => count >= projects.length + 1);
        await holdNextConfirmation(devaim.app);
        await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');
        const folderItem = findSidebarFolderGroup(devaim, 'Boards squad');
        await folderItem.getByText('Deleting…').waitFor();
        await capture('4-folder-being-deleted', devaim.page.locator('.sidebar'));
        const enabledProject = await findFirstEnabled(projects.map((project) => findSidebarProject(devaim, project.issue.title)));
        if (enabledProject !== null) throw new Error(`The project ${projects[enabledProject]?.issue.title} can still be opened.`);
        if (!(await folderItem.locator(':scope > .folder-row .row-menu-button').isDisabled()))
          throw new Error('The folder menu is enabled.');
        await releaseConfirmation(devaim.app, true);
        await findSidebarFolder(devaim, 'Boards squad').waitFor({ state: 'detached' });
        await devaim.page.locator('.project-workspace').waitFor({ state: 'detached' });
        if ((await devaim.page.locator('.project-list .tree-item').count()) > 0) throw new Error('The sidebar still lists items.');
        const leftWorktree = projects.find((project) => fs.existsSync(project.worktreePath));
        if (leftWorktree) throw new Error(`The worktree of ${leftWorktree.issue.title} is still on disk.`);
        const missingBranch = projects.find(
          (project) => runGit(devaim.repoPath, 'branch', '--list', project.branch).trim() !== project.branch,
        );
        if (missingBranch) throw new Error(`The branch ${missingBranch.branch} is gone.`);
        await capture('4-sidebar-after-delete', devaim.page.locator('#app'));
      },
    },
    {
      name: 'The agents and terminals of those projects stop',
      steps: 'Before the deletion, list the processes of devaim that run in the three worktrees. List them again after.',
      expected:
        'Before: the three agents and the Shell terminal run in the worktrees. After: none is left. The integration test checks that they stop before the first worktree is deleted, and that the review sessions stop too.',
      isIssueTest: true,
      async run({ devaim }) {
        await waitForProcessCount(devaim, pathsSquad.projects, (count) => count === 0);
      },
    },
    {
      name: 'An empty folder is deleted after a simple confirmation',
      steps: 'Create the folder `Empty`, then **Delete folder** on it and confirm.',
      expected: 'The dialog only asks **Delete the folder "Empty"?**, with no detail. The folder leaves the sidebar.',
      isIssueTest: true,
      async run({ devaim }) {
        await createFolder(devaim, { name: 'Empty' });
        await answerNextConfirmation(devaim.app, true);
        await openRowMenu(devaim, 'Empty', 'projects.sidebar.deleteFolder');
        await findSidebarFolder(devaim, 'Empty').waitFor({ state: 'detached' });
        await expectConfirmation(devaim, { message: 'Delete the folder "Empty"?', detail: '' });
      },
    },
    {
      name: 'If one project cannot be deleted, devaim deletes the others, keeps its folder and says why',
      steps: `Create the folder \`Done\` with projects from #101 and #103. Lock the worktree of #101 with the reason \`${LOCK_REASON}\`, then **Delete folder** on \`Done\` and confirm.`,
      expected: `A dialog **1 project was not deleted** names **${BUG_ISSUE.title}** and says **Its worktree is locked: ${LOCK_REASON}. Unlock it with git worktree unlock "…", then delete the folder again.**, with the Git message below as a detail, and that its agent and terminals were stopped. **Close** puts the focus back on \`Done\`. The project of #103 and its worktree are deleted. \`Done\` stays, with #101 inside.`,
      isIssueTest: true,
      async run({ devaim, capture }) {
        await createFolder(devaim, { name: 'Done' });
        await addProjectToFolder(devaim, 'Done', BUG_ISSUE.title, 'domain.projectTypes.bug.label');
        await addProjectToFolder(devaim, 'Done', FEATURE_ISSUE.title, 'domain.projectTypes.feature.label');
        const featureWorktree = devaim.fetchProject(FEATURE_ISSUE.number).worktreePath;
        const lockedWorktree = devaim.fetchProject(BUG_ISSUE.number).worktreePath;
        runGit(devaim.repoPath, 'worktree', 'lock', '--reason', LOCK_REASON, lockedWorktree);
        await answerNextConfirmation(devaim.app, true);
        await openRowMenu(devaim, 'Done', 'projects.sidebar.deleteFolder');
        const dialog = devaim.page.getByRole('dialog', { name: '1 project was not deleted' });
        await dialog.getByText(BUG_ISSUE.title, { exact: true }).waitFor();
        await dialog
          .getByText(
            `Its worktree is locked: ${LOCK_REASON}. Unlock it with git worktree unlock "${lockedWorktree}", then delete the folder again.`,
          )
          .waitFor();
        await dialog.getByText(`cannot remove a locked working tree, lock reason: ${LOCK_REASON}`).waitFor();
        await dialog.getByText('The agent and the terminals of this project were stopped.').waitFor();
        await capture('7-project-not-deleted', dialog);
        await dialog.getByRole('button', { name: 'Close' }).click();
        await devaim.page.locator('dialog').waitFor({ state: 'detached' });
        if (!(await findSidebarFolder(devaim, 'Done').evaluate((toggle) => toggle === document.activeElement))) {
          throw new Error('The focus is not back on Done.');
        }
        await findSidebarProject(devaim, FEATURE_ISSUE.title).waitFor({ state: 'detached' });
        if (fs.existsSync(featureWorktree)) throw new Error('The worktree of #103 is still on disk.');
        await findSidebarFolder(devaim, 'Done').waitFor();
        await findSidebarProject(devaim, BUG_ISSUE.title).waitFor();
        await capture('7-sidebar-keeps-done', devaim.page.locator('.sidebar'));
      },
    },
    {
      name: 'Deleting the folder again deletes what is left',
      steps: 'Unlock the worktree of #101, then **Delete folder** on `Done` again and confirm.',
      expected: '`Done` and the project of #101 leave the sidebar, and its worktree folder is deleted.',
      async run({ devaim }) {
        const worktreePath = devaim.fetchProject(BUG_ISSUE.number).worktreePath;
        runGit(devaim.repoPath, 'worktree', 'unlock', worktreePath);
        await answerNextConfirmation(devaim.app, true);
        await openRowMenu(devaim, 'Done', 'projects.sidebar.deleteFolder');
        await findSidebarFolder(devaim, 'Done').waitFor({ state: 'detached' });
        if (fs.existsSync(worktreePath)) throw new Error('The worktree of #101 is still on disk.');
      },
    },
    {
      name: 'The help and the changelog explain it, in English and French',
      steps: 'Open **Help → Projects**, then read `docs/help/fr/projects.md` and `CHANGELOG.md`.',
      expected:
        'Under **Folders**, the help says that **Delete folder** deletes the folder and everything inside after one confirmation, how each project is deleted and what happens when one cannot be. The French page says the same. The changelog has the change under **Unreleased → Changed**.',
      isIssueTest: true,
      async run({ devaim, capture }) {
        await devaim.page.locator('.sidebar').getByRole('button', { name: 'Help', exact: true }).click();
        await devaim.page.getByRole('navigation', { name: 'Help pages' }).getByRole('button', { name: 'Projects', exact: true }).click();
        const article = devaim.page.getByRole('region', { name: 'Projects' }).locator('article');
        const deletionItem = article.getByText(/^Delete folder deletes the folder and everything inside, after one confirmation\./);
        await deletionItem.waitFor();
        await article.getByText(/^If devaim cannot delete a project, it deletes the rest/).waitFor();
        await deletionItem.scrollIntoViewIfNeeded();
        await capture('9-help-folders', deletionItem.locator('..'));
        const frenchPage = readRepositoryFile('docs', 'help', 'fr', 'projects.md');
        if (!frenchPage.includes('**Supprimer le dossier** supprime le dossier et tout son contenu, après une seule confirmation.')) {
          throw new Error('The French help does not explain the deletion.');
        }
        if (!frenchPage.includes('Si devaim ne peut pas supprimer un projet, il supprime le reste')) {
          throw new Error('The French help does not explain a failed project.');
        }
        const unreleased = readRepositoryFile('CHANGELOG.md').split('## [0.2.0]')[0] ?? '';
        if (!/### Changed\n\n- \*\*Delete folder\*\* deletes the folder and everything inside/.test(unreleased)) {
          throw new Error('The changelog has no Changed entry for the folder deletion.');
        }
      },
    },
  ],
};

async function buildBoardsSquad(devaim: DevaimSession): Promise<void> {
  await createFolder(devaim, { name: 'Boards squad' });
  await createFolder(devaim, { name: 'Bugs', parentName: 'Boards squad' });
  await addProjectToFolder(devaim, 'Boards squad', BUG_ISSUE.title, 'domain.projectTypes.bug.label');
  await addProjectToFolder(devaim, 'Boards squad', REMINDERS_ISSUE.title, 'domain.projectTypes.bug.label');
  await openRowMenu(devaim, 'Bugs', 'projects.sidebar.newProjectHere');
  await createProjectFromTitle(devaim, { title: SPIKE_TITLE });
  await findSidebarProject(devaim, SPIKE_TITLE).waitFor();
}

async function addProjectToFolder(devaim: DevaimSession, folderName: string, issueTitle: string, typeLabel: MessageKey): Promise<void> {
  await openRowMenu(devaim, folderName, 'projects.sidebar.newProjectHere');
  await createProjectFromAssignedIssue(devaim, { issueTitle, typeLabel });
  await findSidebarProject(devaim, issueTitle).waitFor();
}

async function openFolderMenu(devaim: DevaimSession, folderName: string): Promise<void> {
  const row = devaim.page.locator('.tree-row', { has: devaim.page.getByText(folderName, { exact: true }) }).first();
  await row.hover();
  await row.getByRole('button', { name: `Actions for ${folderName}` }).click();
  await devaim.page.getByRole('menuitem', { name: 'Delete folder' }).waitFor();
}

async function findFirstEnabled(locators: Locator[]): Promise<number | null> {
  for (const [index, locator] of locators.entries()) if (!(await locator.isDisabled())) return index;
  return null;
}

async function expectConfirmation(
  devaim: DevaimSession,
  { message, detail, confirmLabel = 'Delete folder' }: { message: string; detail: string; confirmLabel?: string },
): Promise<void> {
  let confirmations = await listShownConfirmations(devaim.app);
  for (let attempt = 0; attempt < POLL_ATTEMPTS && confirmations.length === 0; attempt++) {
    await devaim.page.waitForTimeout(POLL_MS);
    confirmations = await listShownConfirmations(devaim.app);
  }
  const confirmation = confirmations.at(-1);
  if (confirmations.length !== 1 || !confirmation) throw new Error(`${confirmations.length} confirmations were shown.`);
  if (confirmation.message !== message) throw new Error(`The confirmation asks ${confirmation.message}`);
  if ((confirmation.detail ?? '') !== detail) throw new Error(`The confirmation reads ${JSON.stringify(confirmation.detail)}`);
  if (confirmation.buttons?.join(', ') !== `${confirmLabel}, Cancel`)
    throw new Error(`The buttons are ${confirmation.buttons?.join(', ')}.`);
}

async function waitForProcessCount(devaim: DevaimSession, projects: Project[], isExpected: (count: number) => boolean): Promise<void> {
  let count = countProcessesInWorktrees(devaim, projects);
  for (let attempt = 0; attempt < POLL_ATTEMPTS && !isExpected(count); attempt++) {
    await devaim.page.waitForTimeout(POLL_MS);
    count = countProcessesInWorktrees(devaim, projects);
  }
  if (!isExpected(count)) throw new Error(`${count} processes of devaim run in the worktrees.`);
}

function countProcessesInWorktrees(devaim: DevaimSession, projects: Project[]): number {
  const processIds = listProcessTree(devaim.app.process());
  const { stdout } = spawnSync('lsof', ['-a', '-d', 'cwd', '-Fn', '-p', processIds.join(',')], { encoding: 'utf8' });
  return stdout
    .split('\n')
    .filter((line) => line.startsWith('n'))
    .filter((line) => projects.some((project) => `${line.slice(1)}/`.startsWith(`${project.worktreePath}/`))).length;
}

async function openFailureDialog(devaim: DevaimSession): Promise<void> {
  await createFolder(devaim, { name: 'Archive' });
  await addProjectToFolder(devaim, 'Archive', REMINDERS_ISSUE.title, 'domain.projectTypes.bug.label');
  runGit(devaim.repoPath, 'worktree', 'lock', '--reason', LOCK_REASON, devaim.fetchProject(REMINDERS_ISSUE.number).worktreePath);
  await answerNextConfirmation(devaim.app, true);
  await openRowMenu(devaim, 'Archive', 'projects.sidebar.deleteFolder');
  await devaim.page.getByRole('dialog', { name: '1 project was not deleted' }).waitFor();
}

function readRepositoryFile(...segments: string[]): string {
  return fs.readFileSync(path.join(process.cwd(), ...segments), 'utf8');
}
