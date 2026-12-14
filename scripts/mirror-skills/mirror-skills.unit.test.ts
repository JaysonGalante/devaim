import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { GithubFolderSource } from '#main/skills/application/ports.ts';
import { MIRRORED_SKILLS_FILE, type MirroredSkill, mirrorSkills } from './mirror-skills.ts';

const SKILL: MirroredSkill = { name: 'risk-review', repo: 'acme/skills', ref: 'main', folder: 'skills/risk-review', commit: 'old-commit' };
const OTHER_SKILL: MirroredSkill = { name: 'spec-audit', repo: 'acme/specs', ref: 'dev', folder: 'specs/audit', commit: 'audit-commit' };

describe('mirrorSkills', () => {
  it('replaces the copy of a skill that changed in its origin, and records the new commit', async () => {
    const mirrorDirectory = setUpMirror([SKILL], { 'risk-review/SKILL.md': 'old', 'risk-review/removed.md': 'gone' });

    const updatedSkills = await mirrorSkills({ origin: buildOrigin('new-commit', { 'SKILL.md': 'new' }), mirrorDirectory });

    assert.deepEqual(updatedSkills, [{ ...SKILL, commit: 'new-commit' }]);
    assert.deepEqual(readFolder(path.join(mirrorDirectory, 'risk-review')), { 'SKILL.md': 'new' });
    assert.deepEqual(readManifest(mirrorDirectory), [{ ...SKILL, commit: 'new-commit' }]);
  });

  it('keeps every other skill of the manifest, in order, when one of them changes', async () => {
    const mirrorDirectory = setUpMirror([SKILL, OTHER_SKILL], { 'risk-review/SKILL.md': 'old', 'spec-audit/SKILL.md': 'audit' });
    const origin: GithubFolderSource = {
      fetchFolderCommit: async ({ repo }) => (repo === SKILL.repo ? 'new-commit' : 'audit-commit'),
      downloadFolder: async ({ directory }) => writeFolder(directory, { 'SKILL.md': 'new' }),
    };

    await mirrorSkills({ origin, mirrorDirectory });

    assert.deepEqual(readManifest(mirrorDirectory), [{ ...SKILL, commit: 'new-commit' }, OTHER_SKILL]);
    assert.deepEqual(readFolder(path.join(mirrorDirectory, 'spec-audit')), { 'SKILL.md': 'audit' });
  });

  it('leaves a skill alone when its origin has not changed', async () => {
    const mirrorDirectory = setUpMirror([SKILL], { 'risk-review/SKILL.md': 'old' });

    const updatedSkills = await mirrorSkills({ origin: buildOrigin('old-commit', { 'SKILL.md': 'new' }), mirrorDirectory });

    assert.deepEqual(updatedSkills, []);
    assert.deepEqual(readFolder(path.join(mirrorDirectory, 'risk-review')), { 'SKILL.md': 'old' });
  });

  it('downloads a skill again when its copy is missing', async () => {
    const mirrorDirectory = setUpMirror([SKILL], {});

    const updatedSkills = await mirrorSkills({ origin: buildOrigin('old-commit', { 'SKILL.md': 'new' }), mirrorDirectory });

    assert.deepEqual(updatedSkills, [SKILL]);
    assert.deepEqual(readFolder(path.join(mirrorDirectory, 'risk-review')), { 'SKILL.md': 'new' });
  });

  it('keeps the old copy and the old commit, and leaves no download folder, when a download fails', async () => {
    const mirrorDirectory = setUpMirror([SKILL], { 'risk-review/SKILL.md': 'old' });
    const origin: GithubFolderSource = {
      fetchFolderCommit: async () => 'new-commit',
      downloadFolder: async () => {
        throw new Error('Not Found');
      },
    };

    await assert.rejects(mirrorSkills({ origin, mirrorDirectory }), {
      message: 'Cannot mirror risk-review from acme/skills (main, skills/risk-review): Not Found',
    });

    assert.deepEqual(readFolder(mirrorDirectory), { 'risk-review/SKILL.md': 'old', [MIRRORED_SKILLS_FILE]: JSON.stringify([SKILL]) });
    assert.deepEqual(fs.readdirSync(mirrorDirectory).sort(), [MIRRORED_SKILLS_FILE, 'risk-review']);
  });
});

function setUpMirror(skills: MirroredSkill[], files: Record<string, string>): string {
  const mirrorDirectory = createTemporaryDirectory('devaim-mirror-');
  writeFolder(mirrorDirectory, { ...files, [MIRRORED_SKILLS_FILE]: JSON.stringify(skills) });
  return mirrorDirectory;
}

function buildOrigin(commit: string, files: Record<string, string>): GithubFolderSource {
  return {
    fetchFolderCommit: async () => commit,
    downloadFolder: async ({ directory }) => writeFolder(directory, files),
  };
}

function writeFolder(directory: string, files: Record<string, string>): void {
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), content);
  }
}

function readFolder(directory: string): Record<string, string> {
  const files = fs.readdirSync(directory, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return Object.fromEntries(
    files.map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return [path.relative(directory, file), fs.readFileSync(file, 'utf8')];
    }),
  );
}

function readManifest(mirrorDirectory: string): MirroredSkill[] {
  return JSON.parse(fs.readFileSync(path.join(mirrorDirectory, MIRRORED_SKILLS_FILE), 'utf8')) as MirroredSkill[];
}
