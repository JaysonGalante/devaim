import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { ProjectFolder } from '#shared/contract';
import { runGit } from '#test-support/temporary.ts';
import { readAccessibleDescription } from './support/accessibility-tree.ts';
import {
  type DevaimSession,
  answerNextConfirmation,
  holdNextConfirmation,
  launchDevaim,
  listShownConfirmations,
  releaseConfirmation,
} from './support/launch-devaim.ts';
import {
  createFolder,
  createProjectFromAssignedIssue,
  createProjectFromTitle,
  findSidebarFolder,
  findSidebarFolderGroup,
  findSidebarProject,
  moveToFolder,
  openRowMenu,
  startNewProject,
} from './support/project-steps.ts';

const ISSUE_TITLE = 'CSV import ignores the row limit';
const OTHER_ISSUE_TITLE = 'Weekly reminders by team lead';
const SPIKE_TITLE = 'Spike on the cache layer';
// The folds of the three folders of a test: whether each toggle is expanded, then whether it shows.
const ALL_FOLDED = [
  { name: 'Boards squad', isExpanded: 'false', isVisible: true },
  { name: 'Bugs', isExpanded: 'false', isVisible: false },
  { name: 'Imports', isExpanded: 'false', isVisible: true },
];
const ALL_UNFOLDED = ALL_FOLDED.map(({ name }) => ({ name, isExpanded: 'true', isVisible: true }));

describe('project folders', () => {
  it('rings the menu item that the keyboard reaches', async () => {
    const devaim = await launchDevaim({ settings: { theme: 'dark' } });
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Boards squad' });
    await findSidebarFolder(devaim, 'Boards squad').hover();
    await devaim.page.getByRole('button', { name: 'Actions for Boards squad' }).focus();
    await devaim.page.keyboard.press('Enter');

    await devaim.page.keyboard.press('ArrowDown');

    const ring = await devaim.page
      .getByRole('menuitem')
      .and(devaim.page.locator(':focus'))
      .evaluate((item) => ({ style: getComputedStyle(item).outlineStyle, color: getComputedStyle(item).outlineColor }));
    assert.deepEqual(ring, { style: 'solid', color: 'rgb(79, 185, 252)' });
  });

  it('creates a project inside a nested folder and hides it when the folder is collapsed', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Boards squad' });
    await createFolder(devaim, { name: 'Bugs', parentName: 'Boards squad' });
    await openRowMenu(devaim, 'Bugs', 'projects.sidebar.newProjectHere');
    await createProjectFromAssignedIssue(devaim, { issueTitle: ISSUE_TITLE, typeLabel: 'domain.projectTypes.bug.label' });

    await findSidebarFolder(devaim, 'Boards squad').click();

    assert.equal(await findSidebarProject(devaim, ISSUE_TITLE).isVisible(), false);
    assert.equal(await findSidebarFolder(devaim, 'Boards squad').getAttribute('aria-expanded'), 'false');
  });

  it('deletes a folder with its projects and subfolder after one confirmation, and keeps the branches', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Boards squad' });
    await createFolder(devaim, { name: 'Bugs', parentName: 'Boards squad' });
    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.newProjectHere');
    await createProjectFromAssignedIssue(devaim, { issueTitle: ISSUE_TITLE, typeLabel: 'domain.projectTypes.bug.label' });
    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.newProjectHere');
    await createProjectFromAssignedIssue(devaim, { issueTitle: OTHER_ISSUE_TITLE, typeLabel: 'domain.projectTypes.bug.label' });
    await openRowMenu(devaim, 'Bugs', 'projects.sidebar.newProjectHere');
    await createProjectFromTitle(devaim, { title: SPIKE_TITLE });
    const projects = [ISSUE_TITLE, OTHER_ISSUE_TITLE, SPIKE_TITLE].map((title) => devaim.fetchProjectByTitle(title));
    await answerNextConfirmation(devaim.app, true);

    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');

    await findSidebarFolder(devaim, 'Boards squad').waitFor({ state: 'detached' });
    assert.deepEqual(await listShownConfirmations(devaim.app), [
      {
        message: 'Delete the folder "Boards squad" and everything inside?',
        detail:
          'This deletes 3 projects: their worktree folders are deleted, and their branches stay in the repository.\n\nIt also deletes 1 subfolder.',
        buttons: ['Delete folder', 'Cancel'],
      },
    ]);
    assert.equal(await devaim.page.getByRole('navigation', { name: 'Projects' }).getByRole('listitem').count(), 0);
    assert.deepEqual(
      projects.map((project) => fs.existsSync(project.worktreePath)),
      [false, false, false],
    );
    assert.deepEqual(
      projects.map((project) => runGit(devaim.repoPath, 'branch', '--list', project.branch).trim()),
      projects.map((project) => project.branch),
    );
  });

  it('marks the folder as being deleted and disables what is inside until the deletion ends', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Boards squad' });
    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.newProjectHere');
    await createProjectFromAssignedIssue(devaim, { issueTitle: ISSUE_TITLE, typeLabel: 'domain.projectTypes.bug.label' });
    await holdNextConfirmation(devaim.app);

    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');

    const folderItem = findSidebarFolderGroup(devaim, 'Boards squad');
    await folderItem.getByText('Deleting…').waitFor();
    const busyState = {
      ariaBusy: await folderItem.getAttribute('aria-busy'),
      isMenuDisabled: await folderItem.getByRole('button', { name: 'Actions for Boards squad', includeHidden: true }).isDisabled(),
      isProjectDisabled: await findSidebarProject(devaim, ISSUE_TITLE).isDisabled(),
    };
    await releaseConfirmation(devaim.app, true);
    await findSidebarFolder(devaim, 'Boards squad').waitFor({ state: 'detached' });
    assert.deepEqual(busyState, { ariaBusy: 'true', isMenuDisabled: true, isProjectDisabled: true });
  });

  it('closes the open project when its folder is deleted', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Boards squad' });
    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.newProjectHere');
    await createProjectFromAssignedIssue(devaim, { issueTitle: ISSUE_TITLE, typeLabel: 'domain.projectTypes.bug.label' });
    await devaim.page.getByRole('region', { name: ISSUE_TITLE }).waitFor();
    await answerNextConfirmation(devaim.app, true);

    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');

    await devaim.page.getByRole('region', { name: ISSUE_TITLE, includeHidden: true }).waitFor({ state: 'detached' });
    assert.equal(await devaim.page.getByRole('region', { name: 'devaim', exact: true }).isVisible(), true);
  });

  it('says which project it could not delete and why, and keeps its folder', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const { worktreePath } = await addLockedProjectToFolder(devaim, 'Boards squad');

    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');

    const dialog = devaim.page.getByRole('dialog', { name: '1 project was not deleted' });
    await dialog
      .getByText(
        `Its worktree is locked: on a USB drive. Unlock it with git worktree unlock "${worktreePath}", then delete the folder again.`,
      )
      .waitFor();
    await dialog.getByText(/cannot remove a locked working tree, lock reason: on a USB drive/).waitFor();
    assert.equal(await dialog.getByText(ISSUE_TITLE, { exact: true }).isVisible(), true);
    assert.equal(await dialog.getByText('The agent and the terminals of this project were stopped.').isVisible(), true);
    assert.equal(await findSidebarFolder(devaim, 'Boards squad').isVisible(), true);
  });

  it('reads the explanation and the list of projects not deleted to screen readers', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await addLockedProjectToFolder(devaim, 'Boards squad');

    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');

    const dialog = devaim.page.getByRole('dialog', { name: '1 project was not deleted' });
    await dialog.waitFor();
    const description = await readAccessibleDescription(dialog);
    assert.match(description ?? '', /^devaim deleted everything else\./);
    assert.match(description ?? '', new RegExp(ISSUE_TITLE));
    assert.match(description ?? '', /The agent and the terminals of this project were stopped\.$/);
  });

  it('puts the focus back on the kept folder when the dialog of projects not deleted closes', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await addLockedProjectToFolder(devaim, 'Boards squad');
    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');
    const dialog = devaim.page.getByRole('dialog', { name: '1 project was not deleted' });

    await dialog.getByRole('button', { name: 'Close' }).click();

    await devaim.page.getByRole('dialog', { name: '1 project was not deleted', includeHidden: true }).waitFor({ state: 'detached' });
    assert.equal(await findSidebarFolder(devaim, 'Boards squad').evaluate((toggle) => toggle === document.activeElement), true);
  });

  it('says why a folder cannot be deleted', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Boards squad' });
    const folderId = findSavedFolderId(devaim, 'Boards squad');
    fs.writeFileSync(path.join(devaim.rootPath, 'user-data', 'folders.json'), '[]');

    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');

    const dialog = devaim.page.getByRole('dialog', { name: 'The folder was not deleted' });
    await dialog.getByText(`No folder with id ${folderId}.`).waitFor();
  });

  it('moves a project to another folder from its menu', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Done' });
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: ISSUE_TITLE, typeLabel: 'domain.projectTypes.bug.label' });

    await moveToFolder(devaim, { rowName: ISSUE_TITLE, folderName: 'Done' });

    const doneGroup = findSidebarFolderGroup(devaim, 'Done');
    await doneGroup.getByRole('button', { name: new RegExp(`^${ISSUE_TITLE}`) }).waitFor();
  });

  it('moves a project into a folder, then out of every folder, when the user drags it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Done' });
    await startNewProject(devaim);
    await createProjectFromTitle(devaim, { title: SPIKE_TITLE });
    const folderId = findSavedFolderId(devaim, 'Done');
    const projectInFolder = findSidebarFolderGroup(devaim, 'Done').getByRole('button', { name: new RegExp(`^${SPIKE_TITLE}`) });

    await findSidebarProject(devaim, SPIKE_TITLE).dragTo(findSidebarFolder(devaim, 'Done'));
    await projectInFolder.waitFor();
    const folderIdInside = devaim.fetchProjectByTitle(SPIKE_TITLE).folderId;
    await dragBelowTheProjects(devaim, SPIKE_TITLE);
    await projectInFolder.waitFor({ state: 'detached' });

    assert.deepEqual([folderIdInside, devaim.fetchProjectByTitle(SPIKE_TITLE).folderId], [folderId, null]);
  });

  it('renames a folder, and sorts the folders by their new names', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Boards squad' });
    await createFolder(devaim, { name: 'Imports' });

    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.rename');
    const dialog = devaim.page.getByRole('dialog', { name: 'Rename folder' });
    const nameBefore = await dialog.getByLabel('Name').inputValue();
    await dialog.getByLabel('Name').fill('Reviews');
    await dialog.getByRole('button', { name: 'Rename' }).click();

    await findSidebarFolder(devaim, 'Reviews').waitFor();
    assert.equal(nameBefore, 'Boards squad');
    assert.deepEqual(await listFolderNames(devaim), ['Imports', 'Reviews']);
  });

  it('folds and unfolds all the folders at once, and keeps them folded after a restart', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Boards squad' });
    await createFolder(devaim, { name: 'Bugs', parentName: 'Boards squad' });
    await createFolder(devaim, { name: 'Imports' });
    const readFolds = () => Promise.all(['Boards squad', 'Bugs', 'Imports'].map((name) => readFold(devaim, name)));

    await devaim.page.getByRole('button', { name: 'Collapse all folders' }).click();
    const folded = await readFolds();
    await devaim.restart();
    const foldedAfterRestart = await readFolds();
    await devaim.page.getByRole('button', { name: 'Expand all folders' }).click();
    const unfolded = await readFolds();

    assert.deepEqual(
      { folded, foldedAfterRestart, unfolded },
      { folded: ALL_FOLDED, foldedAfterRestart: ALL_FOLDED, unfolded: ALL_UNFOLDED },
    );
  });

  it('marks the open project, then the open view, as the current one', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromTitle(devaim, { title: SPIKE_TITLE });
    const project = findSidebarProject(devaim, SPIKE_TITLE);
    const scheduledTasks = devaim.page.getByRole('button', { name: 'Scheduled tasks', exact: true });
    const isCurrent = async (button: Locator) => (await button.getAttribute('aria-current')) === 'page';
    const readCurrent = async () => ({ project: await isCurrent(project), scheduledTasks: await isCurrent(scheduledTasks) });

    const onProject = await readCurrent();
    await scheduledTasks.click();
    const onScheduledTasks = await readCurrent();

    assert.deepEqual(
      { onProject, onScheduledTasks },
      { onProject: { project: true, scheduledTasks: false }, onScheduledTasks: { project: false, scheduledTasks: true } },
    );
  });
});

// Drops the project on the empty part of the list, under its last row, which is outside every folder.
async function dragBelowTheProjects(devaim: DevaimSession, title: string): Promise<void> {
  const list = devaim.page.getByRole('navigation', { name: 'Projects' });
  const { width, height } = (await list.boundingBox())!;
  await findSidebarProject(devaim, title).dragTo(list, { targetPosition: { x: width / 2, y: height - 20 } });
}

async function readFold(devaim: DevaimSession, name: string) {
  const toggle = devaim.page
    .getByRole('navigation', { name: 'Projects' })
    .getByRole('button', { name: new RegExp(`^${name}`), includeHidden: true });
  return { name, isExpanded: await toggle.getAttribute('aria-expanded'), isVisible: await toggle.isVisible() };
}

async function listFolderNames({ page }: DevaimSession): Promise<string[]> {
  const toggles = page.getByRole('navigation', { name: 'Projects' }).getByRole('button', { expanded: true });
  return (await toggles.allInnerTexts()).map((name) => name.split('\n')[0] ?? '');
}

function findSavedFolderId({ rootPath }: DevaimSession, name: string): string {
  const folders = JSON.parse(fs.readFileSync(path.join(rootPath, 'user-data', 'folders.json'), 'utf8')) as ProjectFolder[];
  const folder = folders.find((candidate) => candidate.name === name);
  if (!folder) throw new Error(`No folder named ${name}.`);
  return folder.id;
}

async function addLockedProjectToFolder(devaim: DevaimSession, folderName: string): Promise<{ worktreePath: string }> {
  await createFolder(devaim, { name: folderName });
  await openRowMenu(devaim, folderName, 'projects.sidebar.newProjectHere');
  await createProjectFromAssignedIssue(devaim, { issueTitle: ISSUE_TITLE, typeLabel: 'domain.projectTypes.bug.label' });
  const { worktreePath } = devaim.fetchProject(101);
  runGit(devaim.repoPath, 'worktree', 'lock', '--reason', 'on a USB drive', worktreePath);
  await answerNextConfirmation(devaim.app, true);
  return { worktreePath };
}
