import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createGithubCli } from '#main/integrations/github-cli.ts';
import { createSystemGateway } from '#main/shared/infrastructure/system.ts';
import type { CoreSkillDraft, SkillSync } from '#shared/contract';
import { decodeErrorMessage } from '#shared/errors.ts';
import { useFakeBinaries } from '#test-support/fake-binaries.ts';
import { createScriptedConfirmation, createTestCollection, createTestSettings, createTestSkillFinder } from '#test-support/fakes.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { GithubFolderSource } from './ports.ts';
import { addCoreSkill, listCoreSkills, removeCoreSkill, restoreDefaultCoreSkills, syncCoreSkills } from './manage-core-skills.ts';

useFakeBinaries();

const SKILLS_REPO_SERVED_BY_FAKE_GH = 'acme/skills';
const REPO_WITH_A_LINK_SERVED_BY_FAKE_GH = 'acme/linked-skills';
const REPO_THE_FAKE_GH_ANSWERS_404_FOR = 'acme/missing';
const TRIAGE_SKILL: CoreSkillDraft = {
  projectType: 'bug',
  name: 'bug-triage',
  source: { kind: 'github', repo: SKILLS_REPO_SERVED_BY_FAKE_GH, ref: 'main', path: 'skills/bug-triage' },
};
const FIRST_COMMIT = '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567';
const SECOND_COMMIT = 'fedcba9876543210fedcba9876543210fedcba98';

function setUpCoreSkills({
  confirmationAnswers = [] as boolean[],
  repositorySkills = [] as string[],
  githubFolders = createGithubCli() as GithubFolderSource,
} = {}) {
  const directory = createTemporaryDirectory();
  const repoPath = path.join(directory, 'platform');
  for (const skillName of repositorySkills) writeFile(path.join(repoPath, '.claude', 'skills', skillName, 'SKILL.md'), `# ${skillName}`);
  return {
    skillsDirectory: path.join(directory, 'skills'),
    dependencies: {
      ...createTestSkillFinder(directory, { pluginSkillPaths: { 'fresh-review': '/plugins/review-tools/skills/fresh-review/SKILL.md' } }),
      settings: createTestSettings(directory, { repoPath }),
      confirmation: createScriptedConfirmation(confirmationAnswers),
      skillSyncs: createTestCollection<SkillSync>(directory, 'skill-sync'),
      githubFolders,
      system: createSystemGateway(),
    },
  };
}

function writeFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function useFakeSkillCommit(commit: string): void {
  process.env.DEVAIM_FAKE_SKILL_COMMIT = commit;
  after(() => delete process.env.DEVAIM_FAKE_SKILL_COMMIT);
}

describe('listCoreSkills', () => {
  it('lists the default skills, found in the main clone or the Claude Code plugins', () => {
    const { dependencies } = setUpCoreSkills({ repositorySkills: ['investigate-bug', 'functional-review'] });

    const skills = listCoreSkills(dependencies);

    assert.deepEqual(
      skills.map(({ id, isFound }) => `${id} ${isFound ? 'found' : 'missing'}`),
      [
        'bug-investigate-bug found',
        'feature-functional-review found',
        'feature-accessibility-check missing',
        'feature-fresh-review found',
        'feature-ui-regression-hunt missing',
      ],
    );
  });
});

describe('addCoreSkill', () => {
  it('downloads a GitHub skill with its subfolders and the mode of its files, and records the commit', async () => {
    useFakeSkillCommit(FIRST_COMMIT);
    const { dependencies, skillsDirectory } = setUpCoreSkills();

    const skills = await addCoreSkill(dependencies, TRIAGE_SKILL);

    const triage = skills.find(({ id }) => id === 'bug-bug-triage');
    assert.deepEqual(
      { isFound: triage?.isFound, commit: triage?.sync?.commit, errorMessage: triage?.sync?.errorMessage },
      { isFound: true, commit: FIRST_COMMIT, errorMessage: null },
    );
    assert.match(fs.readFileSync(path.join(skillsDirectory, 'bug-bug-triage', 'SKILL.md'), 'utf8'), /^---\nname: bug-triage/);
    assert.equal(
      fs.readFileSync(path.join(skillsDirectory, 'bug-bug-triage', 'examples', 'example.md'), 'utf8'),
      '# Example\n\nA triaged bug.\n',
    );
    assert.equal(fs.statSync(path.join(skillsDirectory, 'bug-bug-triage', 'scripts', 'check.sh')).mode & 0o777, 0o755);
  });

  it('keeps a GitHub skill whose folder cannot be read, with the error of its check', async () => {
    const { dependencies } = setUpCoreSkills();

    const skills = await addCoreSkill(dependencies, {
      ...TRIAGE_SKILL,
      source: { kind: 'github', repo: REPO_THE_FAKE_GH_ANSWERS_404_FOR, ref: 'main', path: 'skills/x' },
    });

    const triage = skills.find(({ id }) => id === 'bug-bug-triage');
    assert.equal(triage?.isFound, false);
    assert.match(triage?.sync?.errorMessage ?? '', /Not Found/);
  });

  it('refuses a GitHub folder that holds a symbolic link, with a message the user can read', async () => {
    const { dependencies } = setUpCoreSkills();

    const skills = await addCoreSkill(dependencies, {
      ...TRIAGE_SKILL,
      source: { kind: 'github', repo: REPO_WITH_A_LINK_SERVED_BY_FAKE_GH, ref: 'main', path: 'skills/linked' },
    });

    const triage = skills.find(({ id }) => id === 'bug-bug-triage');
    assert.equal(triage?.isFound, false);
    assert.deepEqual(decodeErrorMessage(triage?.sync?.errorMessage ?? ''), {
      key: 'The skill folder holds {path}, a link or a submodule, which devaim cannot download.',
      params: { path: 'shared' },
    });
  });
});

describe('syncCoreSkills', () => {
  it('downloads a GitHub skill again when its folder has a new commit', async () => {
    useFakeSkillCommit(FIRST_COMMIT);
    const { dependencies, skillsDirectory } = setUpCoreSkills();
    await addCoreSkill(dependencies, TRIAGE_SKILL);
    fs.writeFileSync(path.join(skillsDirectory, 'bug-bug-triage', 'SKILL.md'), 'edited by hand');
    useFakeSkillCommit(SECOND_COMMIT);

    const skills = await syncCoreSkills(dependencies);

    assert.equal(skills.find(({ id }) => id === 'bug-bug-triage')?.sync?.commit, SECOND_COMMIT);
    assert.match(fs.readFileSync(path.join(skillsDirectory, 'bug-bug-triage', 'SKILL.md'), 'utf8'), /^---\nname: bug-triage/);
  });

  it('leaves the files alone when the commit did not change', async () => {
    useFakeSkillCommit(FIRST_COMMIT);
    const { dependencies, skillsDirectory } = setUpCoreSkills();
    await addCoreSkill(dependencies, TRIAGE_SKILL);
    fs.writeFileSync(path.join(skillsDirectory, 'bug-bug-triage', 'SKILL.md'), 'edited by hand');

    await syncCoreSkills(dependencies);

    assert.equal(fs.readFileSync(path.join(skillsDirectory, 'bug-bug-triage', 'SKILL.md'), 'utf8'), 'edited by hand');
  });

  it('downloads a GitHub skill again when its folder was deleted, even with the same commit', async () => {
    useFakeSkillCommit(FIRST_COMMIT);
    const { dependencies, skillsDirectory } = setUpCoreSkills();
    await addCoreSkill(dependencies, TRIAGE_SKILL);
    fs.rmSync(path.join(skillsDirectory, 'bug-bug-triage'), { recursive: true });

    const skills = await syncCoreSkills(dependencies);

    assert.equal(skills.find(({ id }) => id === 'bug-bug-triage')?.isFound, true);
  });

  it('does not bring back a skill removed while its check was running', async () => {
    let releaseCheck = () => {};
    const githubFolders: GithubFolderSource = {
      fetchFolderCommit: () => new Promise((resolve) => (releaseCheck = () => resolve(FIRST_COMMIT))),
      downloadFolder: async ({ directory }) => fs.writeFileSync(path.join(directory, 'SKILL.md'), '# Bug triage'),
    };
    const { dependencies, skillsDirectory } = setUpCoreSkills({ githubFolders });
    dependencies.coreSkills.saveSkillsOfType('bug', [{ ...TRIAGE_SKILL, id: 'bug-bug-triage' }]);
    const runningSync = syncCoreSkills(dependencies);
    removeCoreSkill(dependencies, 'bug-bug-triage');

    releaseCheck();
    await runningSync;

    assert.equal(dependencies.skillSyncs.has('bug-bug-triage'), false);
    assert.equal(fs.existsSync(path.join(skillsDirectory, 'bug-bug-triage')), false);
  });
});

describe('removeCoreSkill', () => {
  it('deletes the downloaded files and the sync record of a GitHub skill', async () => {
    useFakeSkillCommit(FIRST_COMMIT);
    const { dependencies, skillsDirectory } = setUpCoreSkills();
    await addCoreSkill(dependencies, TRIAGE_SKILL);

    const skills = removeCoreSkill(dependencies, 'bug-bug-triage');

    assert.equal(
      skills.some(({ id }) => id === 'bug-bug-triage'),
      false,
    );
    assert.equal(fs.existsSync(path.join(skillsDirectory, 'bug-bug-triage')), false);
    assert.equal(dependencies.skillSyncs.has('bug-bug-triage'), false);
  });

  it('refuses an id that is not a configured skill, so it never deletes another folder', () => {
    const { dependencies } = setUpCoreSkills();

    const act = () => removeCoreSkill(dependencies, '..');

    assert.throws(act, /No core skill with id \.\./);
  });
});

describe('restoreDefaultCoreSkills', () => {
  it('puts back the defaults of one project type when the user confirms, and leaves the other types as they are', async () => {
    useFakeSkillCommit(FIRST_COMMIT);
    const { dependencies, skillsDirectory } = setUpCoreSkills({ confirmationAnswers: [true] });
    await addCoreSkill(dependencies, TRIAGE_SKILL);
    removeCoreSkill(dependencies, 'feature-fresh-review');

    const isRestored = await restoreDefaultCoreSkills(dependencies, 'bug');

    assert.equal(isRestored, true);
    assert.deepEqual(
      listCoreSkills(dependencies).map(({ id }) => id),
      ['bug-investigate-bug', 'feature-functional-review', 'feature-accessibility-check', 'feature-ui-regression-hunt'],
    );
    assert.equal(fs.existsSync(path.join(skillsDirectory, 'bug-bug-triage')), false);
  });

  it('changes nothing when the user cancels', async () => {
    useFakeSkillCommit(FIRST_COMMIT);
    const { dependencies } = setUpCoreSkills({ confirmationAnswers: [false] });
    await addCoreSkill(dependencies, TRIAGE_SKILL);

    const isRestored = await restoreDefaultCoreSkills(dependencies, 'bug');

    assert.equal(isRestored, false);
    assert.equal(
      listCoreSkills(dependencies).some(({ id }) => id === 'bug-bug-triage'),
      true,
    );
  });
});
