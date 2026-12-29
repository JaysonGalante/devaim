import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createProjectMediaFiles } from './project-media-files.ts';

const PICTURE = 'a picture';

describe('createProjectMediaFiles', () => {
  itParam(
    'finds a picture by ${value.how}',
    [
      { how: 'its path from the folder', name: () => 'shots/home.png' },
      { how: 'a path that goes up and down', name: () => './docs/../shots/home.png' },
      { how: 'its whole path', name: (folder: string) => path.join(folder, 'shots/home.png') },
      { how: 'its address', name: (folder: string) => pathToFileURL(path.join(folder, 'shots/home.png')).href },
    ],
    async ({ name }) => {
      const { folder } = createFolder();

      const found = await createProjectMediaFiles().find(folder, name(folder));

      assert.deepEqual(
        { ...found?.media, version: null, mimeType: found?.mimeType, size: found?.size },
        { kind: 'image', path: 'shots/home.png', version: null, mimeType: 'image/png', size: PICTURE.length },
      );
    },
  );

  itParam(
    'finds nothing for ${value.what}',
    [
      { what: 'a file that is not there', name: 'shots/gone.png' },
      { what: 'a folder with the name of a picture', name: 'folder.png' },
      { what: 'a file of another type', name: 'notes.txt' },
      { what: 'a path out of the folder', name: '../outside/secret.png' },
      { what: 'a link that leads out of the folder', name: 'outside.png' },
      { what: 'a link with the name of a picture that leads to another type', name: 'disguised.png' },
      { what: 'an address of the web', name: 'https://example.com/home.png' },
      { what: 'an address of another computer', name: 'file://elsewhere/home.png' },
      { what: 'a name with an end of text in it', name: 'shots/home\0.png' },
    ],
    async ({ name }) => {
      const { folder } = createFolder();

      const found = await createProjectMediaFiles().find(folder, name);

      assert.equal(found, null);
    },
  );

  it('finds a file whose name starts with two dots', async () => {
    const { folder } = createFolder();
    fs.writeFileSync(path.join(folder, '..a.png'), PICTURE);

    const found = await createProjectMediaFiles().find(folder, '..a.png');

    assert.equal(found?.media.path, '..a.png');
  });

  it('looks for no path out of the folder', async (t) => {
    const { folder } = createFolder();
    const realpath = t.mock.method(fsPromises, 'realpath');

    await createProjectMediaFiles().find(folder, '/net/secret.example.com/a.png');

    assert.deepEqual(
      realpath.mock.calls.map(({ arguments: [touched] }) => touched),
      [folder],
    );
  });

  it('gives another version once the file changed', async () => {
    const { folder } = createFolder();
    const files = createProjectMediaFiles();
    const before = await files.find(folder, 'shots/home.png');

    fs.utimesSync(path.join(folder, 'shots/home.png'), new Date(), new Date('2030-01-01'));
    const after = await files.find(folder, 'shots/home.png');

    assert.notEqual(after?.media.version, before?.media.version);
  });

  it('finds the files of a folder that is itself behind a link', async () => {
    const { folder, root } = createFolder();
    fs.symlinkSync(folder, path.join(root, 'linked'));

    const found = await createProjectMediaFiles().find(path.join(root, 'linked'), path.join(root, 'linked', 'shots/home.png'));

    assert.equal(found?.media.path, 'shots/home.png');
  });
});

function createFolder(): { root: string; folder: string } {
  const root = createTemporaryDirectory();
  const folder = path.join(root, 'project');
  for (const name of ['project/shots', 'project/docs', 'project/folder.png', 'outside'])
    fs.mkdirSync(path.join(root, name), { recursive: true });
  for (const name of ['project/shots/home.png', 'project/notes.txt', 'outside/secret.png'])
    fs.writeFileSync(path.join(root, name), PICTURE);
  fs.symlinkSync(path.join(root, 'outside/secret.png'), path.join(folder, 'outside.png'));
  fs.symlinkSync(path.join(folder, 'notes.txt'), path.join(folder, 'disguised.png'));
  return { root, folder };
}
