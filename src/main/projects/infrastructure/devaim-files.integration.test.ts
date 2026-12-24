import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createDevaimFileStore } from './devaim-files.ts';

describe('createDevaimFileStore', () => {
  it('writes an image over the one of the same name, but never out of the .devaim folder', () => {
    const project = generateProject({ worktreePath: createTemporaryDirectory() });
    const store = createDevaimFileStore();
    for (const content of ['old', 'new']) store.writeBinary(project, 'issue-media/a.png', Buffer.from(content));

    const act = () => store.writeBinary(project, '../a.png', Buffer.from('new'));

    assert.throws(act, /Refusing to write outside \.devaim/);
    assert.equal(store.read(project, 'issue-media/a.png'), 'new');
    assert.equal(fs.existsSync(path.join(project.worktreePath, 'a.png')), false);
  });

  it('creates an image, but never over another one', () => {
    const project = generateProject({ worktreePath: createTemporaryDirectory() });
    const store = createDevaimFileStore();
    store.createBinary(project, 'investigation/a.png', Buffer.from('old'));

    const act = () => store.createBinary(project, 'investigation/a.png', Buffer.from('new'));

    assert.throws(act, { code: 'EEXIST' });
    assert.equal(store.read(project, 'investigation/a.png'), 'old');
  });
});
