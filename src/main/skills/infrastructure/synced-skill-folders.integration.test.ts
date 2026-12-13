import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createSyncedSkillFolders } from './synced-skill-folders.ts';

describe('createSyncedSkillFolders', () => {
  it('keeps the previous files when a download has no SKILL.md', async () => {
    const directory = createTemporaryDirectory();
    const folders = createSyncedSkillFolders({ directory: () => directory });
    await folders.replace('bug-bug-triage', async (downloadDirectory) =>
      fs.writeFileSync(path.join(downloadDirectory, 'SKILL.md'), 'version 1'),
    );

    const act = () =>
      folders.replace('bug-bug-triage', async (downloadDirectory) =>
        fs.writeFileSync(path.join(downloadDirectory, 'README.md'), 'no skill'),
      );

    await assert.rejects(act, /The folder has no SKILL\.md/);
    assert.equal(fs.readFileSync(folders.buildSkillFilePath('bug-bug-triage'), 'utf8'), 'version 1');
    assert.deepEqual(fs.readdirSync(directory), ['bug-bug-triage']);
  });
});
