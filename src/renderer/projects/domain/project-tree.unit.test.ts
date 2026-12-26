import { describe, expect, it } from 'vitest';
import { rawText, text } from '#shared/i18n/text.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateProjectFolder } from '#test-support/generators/project-folder.ts';
import {
  type TreeItem,
  buildProjectTree,
  chooseItemAfterRemoval,
  containsProject,
  findParentId,
  listBusyFolderIds,
  listDestinationIds,
  listFolderOptions,
  listVisibleItems,
} from './project-tree.ts';

// Squad holds Bugs, which holds Crashes. The folders come in a scrambled order, as the user created them.
const FOLDERS = [
  generateProjectFolder({ id: 'squad', name: 'Squad' }),
  generateProjectFolder({ id: 'crashes', name: 'Crashes', parentId: 'bugs' }),
  generateProjectFolder({ id: 'imports', name: 'Imports' }),
  generateProjectFolder({ id: 'bugs', name: 'Bugs', parentId: 'squad' }),
];
const PROJECTS = [
  generateProject({ id: 'spike' }),
  generateProject({ id: 'crash', folderId: 'crashes' }),
  generateProject({ id: 'csv', folderId: 'imports' }),
];
const TREE = buildProjectTree({ projects: PROJECTS, folders: FOLDERS });
const NONE: ReadonlySet<string> = new Set();
const folder = (id: string): TreeItem => ({ kind: 'folder', id });
const project = (id: string): TreeItem => ({ kind: 'project', id });

describe('containsProject', () => {
  it.each([
    { folderId: 'squad', projectId: 'crash', expected: true },
    { folderId: 'squad', projectId: 'csv', expected: false },
    { folderId: 'imports', projectId: 'csv', expected: true },
  ])('tells whether $folderId holds $projectId, at any depth', ({ folderId, projectId, expected }) => {
    const node = TREE.folders.find((candidate) => candidate.folder.id === folderId);

    const isInside = node && containsProject(node, projectId);

    expect(isInside).toBe(expected);
  });
});

describe('listBusyFolderIds', () => {
  it('gives the folders being deleted, with every folder inside', () => {
    const busyIds = listBusyFolderIds(FOLDERS, new Set(['bugs']));

    expect([...busyIds].sort()).toEqual(['bugs', 'crashes']);
  });
});

describe('findParentId', () => {
  it.each([
    { item: project('crash'), expected: 'crashes' },
    { item: project('spike'), expected: null },
    { item: folder('bugs'), expected: 'squad' },
    { item: folder('squad'), expected: null },
    { item: project('deleted'), expected: null },
  ])('gives the folder that holds the $item.kind $item.id', ({ item, expected }) => {
    const parentId = findParentId(item, { projects: PROJECTS, folders: FOLDERS });

    expect(parentId).toBe(expected);
  });
});

describe('listDestinationIds', () => {
  it.each([
    { reason: 'where it is', item: project('csv'), busyIds: NONE, expected: ['bugs', 'crashes', 'squad', null] },
    { reason: 'the top level, where it is', item: project('spike'), busyIds: NONE, expected: ['bugs', 'crashes', 'imports', 'squad'] },
    { reason: 'itself and what is inside', item: folder('squad'), busyIds: NONE, expected: ['imports'] },
    { reason: 'itself, what is inside and where it is', item: folder('bugs'), busyIds: NONE, expected: ['imports', null] },
    { reason: 'a folder being deleted', item: project('csv'), busyIds: new Set(['bugs', 'crashes']), expected: ['squad', null] },
  ])('lets the $item.kind $item.id go anywhere but $reason', ({ item, busyIds, expected }) => {
    const destinationIds = listDestinationIds(item, { projects: PROJECTS, folders: FOLDERS }, busyIds);

    expect(sortIds(destinationIds)).toEqual(expected);
  });
});

describe('listFolderOptions', () => {
  it('lists the folders by name, indented by depth, after the choice of no folder', () => {
    const options = listFolderOptions(FOLDERS);

    expect(options).toEqual([
      { value: '', label: text('projects.folders.noFolder') },
      { value: 'imports', label: rawText('Imports') },
      { value: 'squad', label: rawText('Squad') },
      { value: 'bugs', label: rawText('\u2003Bugs') },
      { value: 'crashes', label: rawText('\u2003\u2003Crashes') },
    ]);
  });

  it.each([
    { item: folder('bugs'), expected: ['', 'imports', 'squad'] },
    { item: project('crash'), expected: ['', 'imports', 'squad', 'bugs', 'crashes'] },
  ])('leaves out the folders that the $item.kind $item.id cannot enter', ({ item, expected }) => {
    const options = listFolderOptions(FOLDERS, item);

    expect(options.map(({ value }) => value)).toEqual(expected);
  });
});

describe('listVisibleItems', () => {
  it('gives the rows from top to bottom: each folder over what it holds, then the projects', () => {
    const items = listVisibleItems(TREE, NONE);

    expect(items).toEqual([
      folder('imports'),
      project('csv'),
      folder('squad'),
      folder('bugs'),
      folder('crashes'),
      project('crash'),
      project('spike'),
    ]);
  });

  it('leaves out what a folded folder holds', () => {
    const items = listVisibleItems(TREE, new Set(['bugs', 'imports']));

    expect(items).toEqual([folder('imports'), folder('squad'), folder('bugs'), project('spike')]);
  });
});

describe('chooseItemAfterRemoval', () => {
  const before = [folder('imports'), project('csv'), folder('squad'), folder('bugs'), project('spike')];

  it.each([
    {
      reason: 'the next row',
      removed: folder('imports'),
      after: [folder('squad'), folder('bugs'), project('spike')],
      expected: folder('squad'),
    },
    {
      reason: 'the next row that is left',
      removed: folder('squad'),
      after: [folder('imports'), project('spike')],
      expected: project('spike'),
    },
    { reason: 'the row before the last one', removed: project('spike'), after: before.slice(0, 4), expected: folder('bugs') },
    { reason: 'the row itself when it did not leave', removed: folder('squad'), after: before, expected: folder('squad') },
    { reason: 'no row of an empty list', removed: folder('imports'), after: [], expected: null },
    {
      reason: 'the first row that is left when the item was not listed',
      removed: folder('gone'),
      after: [folder('imports')],
      expected: folder('imports'),
    },
  ])('gives $reason', ({ removed, after, expected }) => {
    const item = chooseItemAfterRemoval(removed, { before, after });

    expect(item).toEqual(expected);
  });
});

function sortIds(ids: ReadonlySet<string | null>): Array<string | null> {
  return [...[...ids].filter((id) => id !== null).sort(), ...(ids.has(null) ? [null] : [])];
}
