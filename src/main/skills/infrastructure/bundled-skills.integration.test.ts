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

    const skillPath = createBundledSkills({ appPath: () => path.join(resourcesPath, 'app.asar') }).findBundledSkillPath('risk-review');

    assert.equal(skillPath, path.join(resourcesPath, 'app.asar.unpacked', 'skills', 'risk-review', 'SKILL.md'));
  });

  it('finds a skill in the skills folder when devaim runs from its sources', () => {
    const appPath = createTemporaryDirectory('devaim-sources-');
    writeSkill(path.join(appPath, 'skills', 'risk-review'));

    const skillPath = createBundledSkills({ appPath: () => appPath }).findBundledSkillPath('risk-review');

    assert.equal(skillPath, path.join(appPath, 'skills', 'risk-review', 'SKILL.md'));
  });
});

function writeSkill(skillDirectory: string): void {
  fs.mkdirSync(skillDirectory, { recursive: true });
  fs.writeFileSync(path.join(skillDirectory, 'SKILL.md'), '# risk-review');
}
