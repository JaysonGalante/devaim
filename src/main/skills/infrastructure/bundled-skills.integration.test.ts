import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createBundledSkills } from './bundled-skills.ts';

describe('createBundledSkills', () => {
  it('finds a skill of the packaged app in app.asar.unpacked, where the agent can read it', () => {
    const resourcesPath = createTemporaryDirectory('devaim-resources-');
    writeSkill(path.join(resourcesPath, 'app.asar.unpacked', 'skills', 'risk-review'));

    const skillPath = createBundledSkills({
      appPath: () => path.join(resourcesPath, 'app.asar'),
      copyDirectory: () => path.join(resourcesPath, 'shipped-skills'),
    }).findBundledSkillPath('risk-review');

    assert.equal(skillPath, path.join(resourcesPath, 'app.asar.unpacked', 'skills', 'risk-review', 'SKILL.md'));
  });

  it('finds a skill in the skills folder when devaim runs from its sources', () => {
    const appPath = createTemporaryDirectory('devaim-sources-');
    writeSkill(path.join(appPath, 'skills', 'risk-review'));

    const skillPath = createBundledSkills({
      appPath: () => appPath,
      copyDirectory: () => path.join(appPath, 'shipped-skills'),
    }).findBundledSkillPath('risk-review');

    assert.equal(skillPath, path.join(appPath, 'skills', 'risk-review', 'SKILL.md'));
  });

  it('names the copy in the user data folder, whose path stays the same when the app runs from another folder', () => {
    const userData = createTemporaryDirectory('devaim-user-data-');
    const copyDirectory = () => path.join(userData, 'shipped-skills');
    const launches = ['/tmp/.mount_devaimAAAA', '/tmp/.mount_devaimBBBB'].map((mountName) => {
      const resourcesPath = path.join(createTemporaryDirectory('devaim-mount-'), mountName, 'resources');
      writeSkill(path.join(resourcesPath, 'app.asar.unpacked', 'skills', 'risk-review'));
      const bundledSkills = createBundledSkills({ appPath: () => path.join(resourcesPath, 'app.asar'), copyDirectory });
      bundledSkills.copyShippedSkills();
      return bundledSkills.findBundledSkillPath('risk-review');
    });

    assert.deepEqual(launches, [
      path.join(userData, 'shipped-skills', 'risk-review', 'SKILL.md'),
      path.join(userData, 'shipped-skills', 'risk-review', 'SKILL.md'),
    ]);
  });

  it('replaces the copy at each start, so it holds the skills of the app that runs', () => {
    const userData = createTemporaryDirectory('devaim-user-data-');
    const copyDirectory = () => path.join(userData, 'shipped-skills');
    const oldApp = createTemporaryDirectory('devaim-old-app-');
    writeSkill(path.join(oldApp, 'skills', 'risk-review'), '# risk-review, old');
    writeSkill(path.join(oldApp, 'skills', 'retired-review'));
    createBundledSkills({ appPath: () => oldApp, copyDirectory }).copyShippedSkills();
    const newApp = createTemporaryDirectory('devaim-new-app-');
    writeSkill(path.join(newApp, 'skills', 'risk-review'), '# risk-review, new');

    const bundledSkills = createBundledSkills({ appPath: () => newApp, copyDirectory });
    bundledSkills.copyShippedSkills();

    assert.deepEqual(
      {
        text: fs.readFileSync(bundledSkills.findBundledSkillPath('risk-review') ?? '', 'utf8'),
        hasRetiredSkill: fs.existsSync(path.join(userData, 'shipped-skills', 'retired-review')),
      },
      { text: '# risk-review, new', hasRetiredSkill: false },
    );
  });

  it('never names a copy left by an earlier start, when this start did not copy the skills or could not', () => {
    const userData = createTemporaryDirectory('devaim-user-data-');
    const copyDirectory = () => path.join(userData, 'shipped-skills');
    writeSkill(path.join(userData, 'shipped-skills', 'risk-review'), '# risk-review, copied by an earlier start');
    const appPath = createTemporaryDirectory('devaim-sources-');
    writeSkill(path.join(appPath, 'skills', 'risk-review'));
    const notCopied = createBundledSkills({ appPath: () => appPath, copyDirectory });
    const appWithoutSkills = createTemporaryDirectory('devaim-broken-app-');
    const failedCopy = createBundledSkills({ appPath: () => appWithoutSkills, copyDirectory });

    assert.throws(() => failedCopy.copyShippedSkills(), /ENOENT/);
    assert.deepEqual(
      {
        notCopied: notCopied.findBundledSkillPath('risk-review'),
        failedCopy: failedCopy.findBundledSkillPath('risk-review'),
        userDataFolders: fs.readdirSync(userData),
      },
      { notCopied: path.join(appPath, 'skills', 'risk-review', 'SKILL.md'), failedCopy: null, userDataFolders: ['shipped-skills'] },
    );
  });
});

function writeSkill(skillDirectory: string, content = '# risk-review'): void {
  fs.mkdirSync(skillDirectory, { recursive: true });
  fs.writeFileSync(path.join(skillDirectory, 'SKILL.md'), content);
}
