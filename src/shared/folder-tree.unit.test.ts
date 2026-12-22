import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateProjectFolder } from '#test-support/generators/project-folder.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { buildFolderTree, collectDescendantIds, listFolderChoices, listFolderPathIds } from './folder-tree.ts';

const paths = generateProjectFolder({ name: 'Boards' });
const reminders = generateProjectFolder({ name: 'Reminders', parentId: paths.id });
const bugs = generateProjectFolder({ name: 'Bugs', parentId: paths.id });
const archive = generateProjectFolder({ name: 'archive' });
const folders = [paths, reminders, bugs, archive];

describe('buildFolderTree', () => {
  it('nests the folders by parent, sorted by name, each with its projects', () => {
    const reminderProject = generateProject({ folderId: reminders.id });
    const topLevelProject = generateProject({ folderId: null });

    const tree = buildFolderTree(folders, [reminderProject, topLevelProject]);

    assert.deepEqual(
      tree.folders.map((node) => [node.folder.name, node.folders.map((child) => child.folder.name)]),
      [
        ['archive', []],
        ['Boards', ['Bugs', 'Reminders']],
      ],
    );
    assert.deepEqual(tree.folders[1]?.folders[1]?.projects, [reminderProject]);
    assert.deepEqual(tree.projects, [topLevelProject]);
  });

  it('counts the projects of the subfolders in each folder', () => {
    const projects = [
      generateProject({ folderId: paths.id }),
      generateProject({ folderId: reminders.id }),
      generateProject({ folderId: bugs.id }),
    ];

    const tree = buildFolderTree(folders, projects);

    assert.deepEqual(
      tree.folders.map((node) => [node.folder.name, node.projectCount]),
      [
        ['archive', 0],
        ['Boards', 3],
      ],
    );
  });

  itParam(
    'shows ${value.label} at the top level',
    [
      { label: 'a project whose folder no longer exists', projects: [generateProject({ folderId: 'deleted-folder' })], folders: [] },
      { label: 'a folder whose parent no longer exists', projects: [], folders: [generateProjectFolder({ parentId: 'deleted-folder' })] },
    ],
    ({ projects, folders: orphanFolders }) => {
      const tree = buildFolderTree(orphanFolders, projects);

      assert.equal(tree.projects.length + tree.folders.length, 1);
    },
  );
});

describe('listFolderChoices', () => {
  it('lists the folders in tree order with their depth', () => {
    const choices = listFolderChoices(folders);

    assert.deepEqual(
      choices.map(({ folder, depth }) => [folder.name, depth]),
      [
        ['archive', 0],
        ['Boards', 0],
        ['Bugs', 1],
        ['Reminders', 1],
      ],
    );
  });
});

describe('collectDescendantIds', () => {
  it('collects the subfolders at every depth', () => {
    const deepFolder = generateProjectFolder({ parentId: reminders.id });

    const descendantIds = collectDescendantIds([...folders, deepFolder], paths.id);

    assert.deepEqual(descendantIds.sort(), [bugs.id, deepFolder.id, reminders.id].sort());
  });
});

describe('listFolderPathIds', () => {
  itParam(
    'lists the path of ${value.label}',
    [
      { label: 'a subfolder up to the top level', folderId: reminders.id, expected: [reminders.id, paths.id] },
      { label: 'the top level as empty', folderId: null, expected: [] },
    ],
    ({ folderId, expected }) => {
      const pathIds = listFolderPathIds(folders, folderId);

      assert.deepEqual(pathIds, expected);
    },
  );
});
