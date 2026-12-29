import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { writeJsonFile } from './json-file.ts';

describe('writeJsonFile', () => {
  it('writes through a symbolic link and keeps it', () => {
    const directory = createTemporaryDirectory();
    const realPath = path.join(directory, 'dotfiles', 'opencode.json');
    const linkPath = path.join(directory, 'opencode.json');
    fs.mkdirSync(path.dirname(realPath));
    fs.writeFileSync(realPath, '{}\n');
    fs.symlinkSync(realPath, linkPath);

    writeJsonFile(linkPath, { model: 'google-vertex/claude-opus-5-5@default' });

    assert.deepEqual(
      { isLink: fs.lstatSync(linkPath).isSymbolicLink(), content: fs.readFileSync(realPath, 'utf8') },
      { isLink: true, content: '{\n  "model": "google-vertex/claude-opus-5-5@default"\n}\n' },
    );
  });

  it('keeps the permissions of the file that it replaces', () => {
    const filePath = path.join(createTemporaryDirectory(), 'opencode.json');
    fs.writeFileSync(filePath, '{}\n', { mode: 0o600 });

    writeJsonFile(filePath, { model: 'google-vertex/claude-opus-5-5@default' });

    assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);
  });

  it('leaves nothing beside the file when the write fails, and the file as it was', () => {
    const folder = createTemporaryDirectory();
    fs.mkdirSync(path.join(folder, 'opencode.json'));

    assert.throws(() => {
      writeJsonFile(path.join(folder, 'opencode.json'), {});
    });

    assert.deepEqual(fs.readdirSync(folder), ['opencode.json']);
  });
});
