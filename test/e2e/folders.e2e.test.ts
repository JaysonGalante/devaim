import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { FolderDeletion, Project, ProjectFolder } from '#shared/contract';
import { generateProjectFolder } from '#test-support/generators/project-folder.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { runGit } from '#test-support/temporary.ts';
import { readAccessibleDescription } from './support/accessibility-tree.ts';
import { answerMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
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
import { waitForFocus } from './support/wait-until.ts';

const ISSUE_TITLE = 'CSV import ignores the row limit';
const OTHER_ISSUE_TITLE = 'Weekly reminders by team lead';
const SPIKE_TITLE = 'Spike on the cache layer';
const IMPORTS_FOLDER = generateProjectFolder({ name: 'Imports' });
const SQUAD_FOLDER = generateProjectFolder({ name: 'Boards squad' });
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

  it('puts the focus back on the kept folder even when the open project went with the others', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await addLockedProjectToFolder(devaim, 'Boards squad');
    await startNewProject(devaim);
    await createProjectFromTitle(devaim, { title: 'Spike on the cache layer' });
    await devaim.page.getByRole('region', { name: 'Spike on the cache layer' }).waitFor();
    await moveToFolder(devaim, { rowName: 'Spike on the cache layer', folderName: 'Boards squad' });
    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');
    const dialog = devaim.page.getByRole('dialog', { name: '1 project was not deleted' });

    await dialog.getByRole('button', { name: 'Close' }).click();

    await devaim.page.getByRole('dialog', { name: '1 project was not deleted', includeHidden: true }).waitFor({ state: 'detached' });
    assert.equal(await devaim.page.getByRole('region', { name: ISSUE_TITLE }).isVisible(), true);
    assert.equal(await waitForFocus(findSidebarFolder(devaim, 'Boards squad')), true);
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

  it('keeps the keyboard focus on its row while a project changes', async () => {
    // The window opens the first project, whose agent starts. The other one never opens, so nothing but the test changes it.
    const [opened, project] = [generateProject(), generateProject()];
    const devaim = await launchDevaim({ userDataFiles: { 'projects.json': [opened, project] } });
    after(() => devaim.close());
    await devaim.page.getByRole('button', { name: 'Help', exact: true }).click();
    const row = findSidebarProject(devaim, project.issue.title);
    await row.focus();

    await sendProjectUpdated(devaim, { ...project, status: 'setup-failed' });
    await row.getByText('Failed').waitFor();

    assert.equal(await isFocused(row), true);
  });

  it('unfolds the folder of a project just created in it', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'folders.json': [IMPORTS_FOLDER] } });
    after(() => devaim.close());
    await findSidebarFolder(devaim, 'Imports').click();

    await openRowMenu(devaim, 'Imports', 'projects.sidebar.newProjectHere');
    await createProjectFromTitle(devaim, { title: SPIKE_TITLE });

    await findSidebarProject(devaim, SPIKE_TITLE).waitFor();
    assert.equal((await readFold(devaim, 'Imports')).isExpanded, 'true');
  });

  it('leaves what the window shows as it is when a folder is deleted with projects that are not open', async () => {
    const [first, open, deleted] = [generateProject(), generateProject(), generateProject({ folderId: SQUAD_FOLDER.id })];
    const devaim = await launchDevaim({
      userDataFiles: { 'folders.json': [IMPORTS_FOLDER, SQUAD_FOLDER], 'projects.json': [first, open, deleted] },
    });
    after(() => devaim.close());
    await findSidebarProject(devaim, open.issue.title).click();
    await answerMainProcessCalls(devaim.app, 'deleteFolder', [
      { value: { projects: [first, open], folders: [IMPORTS_FOLDER], failures: [] } satisfies FolderDeletion },
    ]);

    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');
    await findSidebarProject(devaim, deleted.issue.title).waitFor({ state: 'detached' });
    // The shell closes the project deleted before it shows another one.
    await devaim.page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));

    assert.equal(await devaim.page.getByRole('region', { name: open.issue.title }).isVisible(), true);
    assert.equal(await findSidebarProject(devaim, open.issue.title).getAttribute('aria-current'), 'page');
  });

  it('gives the keyboard focus back to the menu of a row once it is renamed or moved', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'folders.json': [IMPORTS_FOLDER, SQUAD_FOLDER] } });
    after(() => devaim.close());

    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.rename');
    await fillAndConfirm(devaim, { name: 'Reviews', button: 'Rename' });
    const isFocusedOnceRenamed = await isFocused(findRowMenu(devaim, 'Reviews'));
    await moveToFolder(devaim, { rowName: 'Reviews', folderName: 'Imports' });

    assert.deepEqual([isFocusedOnceRenamed, await isFocused(findRowMenu(devaim, 'Reviews'))], [true, true]);
  });

  it('gives the keyboard focus to the next row once a folder is deleted, and to the folder when the user cancels', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'folders.json': [IMPORTS_FOLDER, SQUAD_FOLDER] } });
    after(() => devaim.close());
    const squad = findSidebarFolder(devaim, 'Boards squad');

    await answerNextConfirmation(devaim.app, false);
    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');
    await squad.getByText('0', { exact: true }).waitFor();
    const isFocusedOnceCancelled = await isFocused(squad);
    await answerNextConfirmation(devaim.app, true);
    await openRowMenu(devaim, 'Boards squad', 'projects.sidebar.deleteFolder');
    await squad.waitFor({ state: 'detached' });

    assert.deepEqual([isFocusedOnceCancelled, await isFocused(findSidebarFolder(devaim, 'Imports'))], [true, true]);
  });

  it('says why a project dropped on a folder did not move, until the next drop works', async () => {
    const devaim = await launchDevaim({ userDataFiles: { 'folders.json': [IMPORTS_FOLDER] } });
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromTitle(devaim, { title: SPIKE_TITLE });
    await answerMainProcessCalls(devaim.app, 'updateProject', [{ error: 'EACCES: permission denied' }]);
    const alert = devaim.page.getByRole('complementary').getByRole('alert');

    await findSidebarProject(devaim, SPIKE_TITLE).dragTo(findSidebarFolder(devaim, 'Imports'));
    await alert.getByText('EACCES: permission denied').waitFor();
    await findSidebarProject(devaim, SPIKE_TITLE).dragTo(findSidebarFolder(devaim, 'Imports'));
    await alert.waitFor({ state: 'hidden' });

    assert.equal(devaim.fetchProjectByTitle(SPIKE_TITLE).folderId, IMPORTS_FOLDER.id);
  });

  it('keeps the dialog of a folder open while the folder is saved, then shows the folder', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const release = await holdMainProcessCalls(devaim.app, 'createFolder');
    const dialog = devaim.page.getByRole('dialog');
    await devaim.page.getByRole('button', { name: 'New folder' }).click();
    await fillAndConfirm(devaim, { name: 'Imports', button: 'Create folder', isAwaited: false });

    await devaim.page.keyboard.press('Escape');
    // A dialog closes in a later task of the page.
    await devaim.page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
    const isOpenWhileSaved = await dialog.isVisible();
    await release();
    await dialog.waitFor({ state: 'detached' });

    assert.equal(isOpenWhileSaved, true);
    await findSidebarFolder(devaim, 'Imports').waitFor();
  });
});

async function fillAndConfirm(
  { page }: DevaimSession,
  { name, button, isAwaited = true }: { name: string; button: string; isAwaited?: boolean },
) {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByRole('button', { name: button }).click();
  if (isAwaited) await dialog.waitFor({ state: 'detached' });
}

function findRowMenu({ page }: DevaimSession, name: string): Locator {
  return page.getByRole('button', { name: `Actions for ${name}`, exact: true });
}

function isFocused(control: Locator): Promise<boolean> {
  return control.evaluate((element) => element === document.activeElement);
}

// The event that the main process sends when a project changes, such as when its agent starts.
function sendProjectUpdated({ app }: DevaimSession, project: Project): Promise<void> {
  return app.evaluate(({ BrowserWindow }, updated) => {
    BrowserWindow.getAllWindows()[0]?.webContents.send('projectUpdated', updated);
  }, project);
}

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
