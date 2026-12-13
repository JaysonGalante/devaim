import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createScriptedConfirmation, createTestCollection } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { Project, ProjectFolder } from '../../../shared/contract/projects.ts';
import { UserFacingError } from '../../../shared/errors.ts';
import { createFolder, deleteFolder, updateFolder } from './manage-folders.ts';

function setUpFolders(confirmationAnswers: boolean[] = []) {
  const root = createTemporaryDirectory();
  return {
    folders: createTestCollection<ProjectFolder>(root, 'folder'),
    projects: createTestCollection<Project>(root, 'project'),
    confirmation: createScriptedConfirmation(confirmationAnswers),
  };
}

describe('createFolder', () => {
  it('creates a folder inside another one', () => {
    const dependencies = setUpFolders();
    const parent = createFolder(dependencies, { name: 'Paths', parentId: null });

    const child = createFolder(dependencies, { name: ' Reminders ', parentId: parent.id });

    assert.equal(child.name, 'Reminders');
    assert.deepEqual(dependencies.folders.fetchAll(), [child, parent]);
  });

  it('refuses a parent that does not exist', () => {
    const dependencies = setUpFolders();

    const act = () => createFolder(dependencies, { name: 'Paths', parentId: 'missing-folder' });

    assert.throws(act, /No folder with id missing-folder/);
  });
});

describe('updateFolder', () => {
  it('renames a folder and keeps its place', () => {
    const dependencies = setUpFolders();
    const parent = createFolder(dependencies, { name: 'Paths', parentId: null });
    const folder = createFolder(dependencies, { name: 'Reminders', parentId: parent.id });

    const renamedFolder = updateFolder(dependencies, folder.id, { name: 'Learner reminders' });

    assert.deepEqual(renamedFolder, { ...folder, name: 'Learner reminders' });
  });

  it('refuses to move a folder into its own subfolder', () => {
    const dependencies = setUpFolders();
    const parent = createFolder(dependencies, { name: 'Paths', parentId: null });
    const child = createFolder(dependencies, { name: 'Reminders', parentId: parent.id });

    const act = () => updateFolder(dependencies, parent.id, { parentId: child.id });

    assert.throws(act, (error: unknown) => error instanceof UserFacingError);
    assert.equal(dependencies.folders.fetch(parent.id).parentId, null);
  });
});

describe('deleteFolder', () => {
  it('moves the projects and subfolders up one level, after the user confirms', async () => {
    const dependencies = setUpFolders([true]);
    const parent = createFolder(dependencies, { name: 'Paths', parentId: null });
    const folder = createFolder(dependencies, { name: 'Reminders', parentId: parent.id });
    const subfolder = createFolder(dependencies, { name: 'Emails', parentId: folder.id });
    const project = generateProject({ folderId: folder.id });
    dependencies.projects.insert(project);

    const projectsAndFolders = await deleteFolder(dependencies, folder.id);

    assert.deepEqual(projectsAndFolders?.projects, [{ ...project, folderId: parent.id }]);
    assert.deepEqual(
      projectsAndFolders?.folders.map((candidate) => [candidate.name, candidate.parentId]),
      [
        ['Emails', parent.id],
        ['Paths', null],
      ],
    );
    assert.equal(dependencies.folders.has(subfolder.id), true);
  });

  it('keeps the folder when the user cancels', async () => {
    const dependencies = setUpFolders([false]);
    const folder = createFolder(dependencies, { name: 'Paths', parentId: null });

    const projectsAndFolders = await deleteFolder(dependencies, folder.id);

    assert.equal(projectsAndFolders, null);
    assert.equal(dependencies.folders.has(folder.id), true);
  });
});
