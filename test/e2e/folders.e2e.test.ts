import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { answerNextConfirmation, launchDevaim } from './support/launch-devaim.ts';
import {
  createFolder,
  createProjectFromAssignedIssue,
  findSidebarFolder,
  findSidebarFolderGroup,
  findSidebarProject,
  moveToFolder,
  openRowMenu,
  startNewProject,
} from './support/project-steps.ts';

const ISSUE_TITLE = 'CSV invite ignores the new users limit';

describe('project folders', () => {
  it('rings the menu item that the keyboard reaches', async () => {
    const devaim = await launchDevaim({ settings: { theme: 'dark' } });
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Paths squad' });
    await findSidebarFolder(devaim, 'Paths squad').hover();
    await devaim.page.getByRole('button', { name: 'Actions for Paths squad' }).focus();
    await devaim.page.keyboard.press('Enter');

    await devaim.page.keyboard.press('ArrowDown');

    const ring = await devaim.page
      .locator('.menu-item:focus')
      .evaluate((item) => ({ style: getComputedStyle(item).outlineStyle, color: getComputedStyle(item).outlineColor }));
    assert.deepEqual(ring, { style: 'solid', color: 'rgb(75, 139, 245)' });
  });

  it('creates a project inside a nested folder and hides it when the folder is collapsed', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Paths squad' });
    await createFolder(devaim, { name: 'Bugs', parentName: 'Paths squad' });
    await openRowMenu(devaim, 'Bugs', 'New project here');
    await createProjectFromAssignedIssue(devaim, { issueTitle: ISSUE_TITLE, typeLabel: 'Bug investigation' });

    await findSidebarFolder(devaim, 'Paths squad').click();

    assert.equal(await findSidebarProject(devaim, ISSUE_TITLE).isVisible(), false);
    assert.equal(await findSidebarFolder(devaim, 'Paths squad').getAttribute('aria-expanded'), 'false');
  });

  it('keeps the projects of a deleted folder, one level up', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Paths squad' });
    await openRowMenu(devaim, 'Paths squad', 'New project here');
    await createProjectFromAssignedIssue(devaim, { issueTitle: ISSUE_TITLE, typeLabel: 'Bug investigation' });
    await answerNextConfirmation(devaim.app, true);

    await openRowMenu(devaim, 'Paths squad', 'Delete folder');

    await findSidebarFolder(devaim, 'Paths squad').waitFor({ state: 'detached' });
    assert.equal(await findSidebarProject(devaim, ISSUE_TITLE).isVisible(), true);
  });

  it('moves a project to another folder from its menu', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createFolder(devaim, { name: 'Done' });
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: ISSUE_TITLE, typeLabel: 'Bug investigation' });

    await moveToFolder(devaim, { rowName: ISSUE_TITLE, folderName: 'Done' });

    const doneGroup = findSidebarFolderGroup(devaim, 'Done');
    await doneGroup.getByRole('button', { name: new RegExp(`^${ISSUE_TITLE}`) }).waitFor();
  });
});
