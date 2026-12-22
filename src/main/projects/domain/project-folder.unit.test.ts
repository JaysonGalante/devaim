import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { generateProjectFolder } from '#test-support/generators/project-folder.ts';
import { itParam } from '#test-support/it-param.ts';
import { assertFolderMove, buildFolderName, listFolderIdsDeepestFirst } from './project-folder.ts';

describe('buildFolderName', () => {
  it('trims the name', () => {
    const name = buildFolderName('  Boards squad  ');

    assert.equal(name, 'Boards squad');
  });

  itParam(
    'refuses ${value.label}',
    [
      { label: 'an empty name', name: '   ', key: 'errors.projects.missingFolderName' },
      { label: 'a name over 60 characters', name: 'x'.repeat(61), key: 'errors.projects.folderNameTooLong' },
    ],
    ({ name, key }) => {
      const act = () => buildFolderName(name);

      assert.throws(act, (error: unknown) => error instanceof UserFacingError && error.text.key === key);
    },
  );
});

describe('assertFolderMove', () => {
  const parent = generateProjectFolder();
  const child = generateProjectFolder({ parentId: parent.id });
  const grandchild = generateProjectFolder({ parentId: child.id });
  const sibling = generateProjectFolder();
  const folders = [parent, child, grandchild, sibling];

  itParam(
    'refuses to move a folder into ${value.label}',
    [
      { label: 'itself', parentId: parent.id },
      { label: 'its child', parentId: child.id },
      { label: 'its grandchild', parentId: grandchild.id },
    ],
    ({ parentId }) => {
      const act = () => assertFolderMove(folders, parent.id, parentId);

      assert.throws(act, (error: unknown) => error instanceof UserFacingError);
    },
  );

  itParam(
    'lets a folder move into ${value.label}',
    [
      { label: 'another folder', parentId: sibling.id },
      { label: 'the top level', parentId: null },
    ],
    ({ parentId }) => {
      const act = () => assertFolderMove(folders, parent.id, parentId);

      assert.doesNotThrow(act);
    },
  );
});

describe('listFolderIdsDeepestFirst', () => {
  it('lists the folder after its subfolders, the deepest ones first', () => {
    const parent = generateProjectFolder();
    const shallowChild = generateProjectFolder({ parentId: parent.id });
    const deepChild = generateProjectFolder({ parentId: parent.id });
    const grandchild = generateProjectFolder({ parentId: deepChild.id });
    const otherFolder = generateProjectFolder();

    const folderIds = listFolderIdsDeepestFirst([parent, shallowChild, deepChild, grandchild, otherFolder], parent.id);

    assert.deepEqual(folderIds, [grandchild.id, shallowChild.id, deepChild.id, parent.id]);
  });
});
