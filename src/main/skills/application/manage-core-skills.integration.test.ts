import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createGithubCli } from '#main/integrations/github-cli.ts';
import { createSystemGateway } from '#main/shared/infrastructure/system.ts';
import type { CoreSkillDraft, SkillSync } from '#shared/contract';
import { decodeErrorMessage } from '#shared/errors.ts';
import { useFakeBinaries } from '#test-support/fake-binaries.ts';
import { createTestCollection, createTestSettings, createTestSkillFinder } from '#test-support/fakes.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import type { GithubFolderSource } from './ports.ts';
import { addCoreSkill, listCoreSkills, removeCoreSkill, setCoreSkillEnabled, syncCoreSkills } from './manage-core-skills.ts';

useFakeBinaries();

const SKILLS_REPO_SERVED_BY_FAKE_GH = 'acme/skills';
const REPO_WITH_A_LINK_SERVED_BY_FAKE_GH = 'acme/linked-skills';
const REPO_THE_FAKE_GH_ANSWERS_404_FOR = 'acme/missing';
const TRIAGE_SKILL: CoreSkillDraft = {
  projectType: 'bug',
  name: 'bug-triage',
  source: { kind: 'github', repo: SKILLS_REPO_SERVED_BY_FAKE_GH, ref: 'main', path: 'skills/bug-triage' },
  usage: 'brief',
};
const FIRST_COMMIT = '0a1b2c3d4e5f60718293a4b5c6d7e8f901234567';
const SECOND_COMMIT = 'fedcba9876543210fedcba9876543210fedcba98';

const DEVAIM_SKILL_NAMES = ['investigation-fundamentals', 'dri-fundamentals', 'feature-fundamentals', 'fresh-review'];
const DEVAIM_SKILL_IDS = ['bug-investigation-fundamentals', 'dri-dri-fundamentals', 'feature-feature-fundamentals', 'feature-fresh-review'];

function setUpCoreSkills({
  repositorySkills = [] as string[],
  githubFolders = createGithubCli() as GithubFolderSource,
  bundledSkillNames = ['fresh-review'],
} = {}) {
  const directory = createTemporaryDirectory();
  const repoPath = path.join(directory, 'platform');
  for (const skillName of repositorySkills) writeFile(path.join(repoPath, '.claude', 'skills', skillName, 'SKILL.md'), `# ${skillName}`);
  return {
    skillsDirectory: path.join(directory, 'skills'),
    dependencies: {
      ...createTestSkillFinder(directory, { bundledSkillNames }),
      settings: createTestSettings(directory, { repoPath }),
      skillSyncs: createTestCollection<SkillSync>(directory, 'skill-sync'),
      githubFolders,
      system: createSystemGateway(),
    },
  };
}

function createRecordingGithubFolders(): GithubFolderSource & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    fetchFolderCommit: ({ repo, folder }) => {
      calls.push(`commit ${repo} ${folder}`);
      return Promise.reject(new Error('GitHub is not reachable in this test.'));
    },
    downloadFolder: ({ repo, folder }) => {
      calls.push(`download ${repo} ${folder}`);
      return Promise.reject(new Error('GitHub is not reachable in this test.'));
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
  it('lists the built-in skills, found in the main clone or in the copies shipped with devaim', () => {
    const { dependencies } = setUpCoreSkills({ repositorySkills: ['investigate-bug', 'functional-review'] });

    const skills = listCoreSkills(dependencies);

    assert.deepEqual(
      skills.map(({ id, isFound }) => `${id} ${isFound ? 'found' : 'missing'}`),
      [
        'bug-investigation-fundamentals missing',
        'bug-investigate-bug found',
        'dri-dri-fundamentals missing',
        'feature-feature-fundamentals missing',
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

    assert.deepEqual(
      skills.filter(({ projectType }) => projectType === 'bug').map(({ id }) => id),
      ['bug-investigation-fundamentals', 'bug-investigate-bug', 'bug-bug-triage'],
    );
    const triage = skills.find(({ id }) => id === 'bug-bug-triage');
    assert.deepEqual(
      { isFound: triage?.isFound, isBuiltIn: triage?.isBuiltIn, commit: triage?.sync?.commit, errorMessage: triage?.sync?.errorMessage },
      { isFound: true, isBuiltIn: false, commit: FIRST_COMMIT, errorMessage: null },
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
      key: 'errors.github.unsupportedEntry',
      params: { path: 'shared' },
    });
  });

  it('refuses the name of a built-in skill of the same type', async () => {
    const { dependencies } = setUpCoreSkills();

    const act = () => addCoreSkill(dependencies, { ...TRIAGE_SKILL, name: 'investigate-bug' });

    await assert.rejects(act, /errors\.skills\.skillTaken/);
  });
});

describe('syncCoreSkills', () => {
  it('finds the skills of devaim in the copy shipped with the app, without asking GitHub', async () => {
    const githubFolders = createRecordingGithubFolders();
    const { dependencies } = setUpCoreSkills({ githubFolders, bundledSkillNames: DEVAIM_SKILL_NAMES });

    const skills = await syncCoreSkills(dependencies);

    assert.deepEqual(
      {
        skills: skills.filter(({ source }) => source.kind === 'app').map(({ id, isFound, sync }) => ({ id, isFound, sync })),
        githubCalls: githubFolders.calls,
      },
      { skills: DEVAIM_SKILL_IDS.map((id) => ({ id, isFound: true, sync: null })), githubCalls: [] },
    );
  });

  it('forgets the sync records of the skills of devaim, and keeps their files for the briefs of older projects', async () => {
    const { dependencies, skillsDirectory } = setUpCoreSkills({ bundledSkillNames: DEVAIM_SKILL_NAMES });
    const syncedFile = path.join(skillsDirectory, 'bug-investigation-fundamentals', 'SKILL.md');
    writeFile(syncedFile, '# investigation-fundamentals');
    dependencies.skillSyncs.insert({
      id: 'bug-investigation-fundamentals',
      commit: FIRST_COMMIT,
      checkedAt: '2026-12-18T10:00:00.000Z',
      errorMessage: null,
    });

    await syncCoreSkills(dependencies);

    assert.deepEqual(
      { hasRecord: dependencies.skillSyncs.has('bug-investigation-fundamentals'), hasFile: fs.existsSync(syncedFile) },
      { hasRecord: false, hasFile: true },
    );
  });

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
    let markCheckStarted = () => {};
    const checkStarted = new Promise<void>((resolve) => (markCheckStarted = resolve));
    const githubFolders: GithubFolderSource = {
      fetchFolderCommit: ({ repo }) => {
        if (repo !== SKILLS_REPO_SERVED_BY_FAKE_GH) return Promise.reject(new Error('Not served in this test.'));
        markCheckStarted();
        return new Promise((resolve) => (releaseCheck = () => resolve(FIRST_COMMIT)));
      },
      downloadFolder: async ({ directory }) => fs.writeFileSync(path.join(directory, 'SKILL.md'), '# Bug triage'),
    };
    const { dependencies, skillsDirectory } = setUpCoreSkills({ githubFolders });
    dependencies.coreSkills.saveAddedSkills('bug', [{ ...TRIAGE_SKILL, id: 'bug-bug-triage', isBuiltIn: false, isEnabled: true }]);
    const runningSync = syncCoreSkills(dependencies);
    await checkStarted;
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

  itParam(
    'refuses ${value.label}, so it never deletes another folder',
    [
      { label: 'an id that is not a skill', skillId: '..' },
      { label: 'a built-in skill', skillId: 'bug-investigate-bug' },
    ],
    ({ skillId }) => {
      const { dependencies } = setUpCoreSkills();

      const act = () => removeCoreSkill(dependencies, skillId);

      assert.throws(act, /No added core skill with id/);
    },
  );
});

describe('setCoreSkillEnabled', () => {
  it('keeps every other turned-off skill of the type when one is turned back on', async () => {
    const { dependencies } = setUpCoreSkills();
    await setCoreSkillEnabled(dependencies, 'feature-functional-review', false);
    await setCoreSkillEnabled(dependencies, 'feature-fresh-review', false);

    const skills = await setCoreSkillEnabled(dependencies, 'feature-functional-review', true);

    assert.deepEqual(
      skills.filter(({ projectType }) => projectType === 'feature').map(({ name, isEnabled }) => `${name} ${isEnabled}`),
      ['feature-fundamentals true', 'functional-review true', 'accessibility-check true', 'fresh-review false', 'ui-regression-hunt true'],
    );
  });

  it('turns a built-in skill off and keeps it listed', async () => {
    const { dependencies } = setUpCoreSkills();

    const skills = await setCoreSkillEnabled(dependencies, 'feature-fresh-review', false);

    assert.deepEqual(
      skills.filter(({ projectType }) => projectType === 'feature').map(({ name, isEnabled }) => `${name} ${isEnabled}`),
      ['feature-fundamentals true', 'functional-review true', 'accessibility-check true', 'fresh-review false', 'ui-regression-hunt true'],
    );
  });

  it('turns a skill of devaim back on from the copy shipped with the app, without asking GitHub', async () => {
    const githubFolders = createRecordingGithubFolders();
    const { dependencies } = setUpCoreSkills({ githubFolders, bundledSkillNames: DEVAIM_SKILL_NAMES });
    await setCoreSkillEnabled(dependencies, 'dri-dri-fundamentals', false);

    const skills = await setCoreSkillEnabled(dependencies, 'dri-dri-fundamentals', true);

    const fundamentals = skills.find(({ id }) => id === 'dri-dri-fundamentals');
    assert.deepEqual(
      { isEnabled: fundamentals?.isEnabled, isFound: fundamentals?.isFound, githubCalls: githubFolders.calls },
      { isEnabled: true, isFound: true, githubCalls: [] },
    );
  });

  it('refuses a skill the user added, which can be removed instead', async () => {
    useFakeSkillCommit(FIRST_COMMIT);
    const { dependencies } = setUpCoreSkills();
    await addCoreSkill(dependencies, TRIAGE_SKILL);

    const act = () => setCoreSkillEnabled(dependencies, 'bug-bug-triage', false);

    await assert.rejects(act, /No built-in core skill with id bug-bug-triage/);
  });
});
