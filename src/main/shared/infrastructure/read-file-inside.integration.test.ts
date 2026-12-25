import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { readFileInside } from './read-file-inside.ts';

function setUpFolders() {
  const root = createTemporaryDirectory();
  const folder = path.join(root, 'images');
  for (const name of ['images/deep', 'images-of-others']) fs.mkdirSync(path.join(root, name), { recursive: true });
  for (const name of ['images/a.png', 'images/deep/b.png', 'images-of-others/c.png']) fs.writeFileSync(path.join(root, name), name);
  fs.symlinkSync(path.join(folder, 'a.png'), path.join(folder, 'inside.png'));
  fs.symlinkSync(path.join(root, 'images-of-others/c.png'), path.join(folder, 'outside.png'));
  fs.symlinkSync(path.join(root, 'images-of-others'), path.join(folder, 'others'));
  return folder;
}

describe('readFileInside', () => {
  itParam('reads ${value}', ['a.png', 'deep/b.png', 'inside.png'], (relativePath) => {
    const folder = setUpFolders();

    const content = readFileInside(folder, relativePath);

    assert.equal(content?.toString(), relativePath === 'inside.png' ? 'images/a.png' : `images/${relativePath}`);
  });

  itParam(
    'gives nothing for ${value}',
    ['none.png', 'deep', '../images-of-others/c.png', 'outside.png', 'others/c.png'],
    (relativePath) => {
      const folder = setUpFolders();

      const content = readFileInside(folder, relativePath);

      assert.equal(content, null);
    },
  );
});
