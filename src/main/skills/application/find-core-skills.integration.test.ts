import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createSystemGateway } from '#main/shared/infrastructure/system.ts';
import type { CoreSkill } from '#shared/contract';
import { createTestSkillFinder } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { findProjectSkills } from './find-core-skills.ts';

const PLUGIN_SKILL_PATH = '/plugins/review-tools/skills/security-review/SKILL.md';
const BUILT_IN_REVIEW_IDS = [
  'feature-functional-review',
  'feature-accessibility-check',
  'feature-fresh-review',
  'feature-ui-regression-hunt',
];

function buildAddedReview(name: string, source: CoreSkill['source']): CoreSkill {
  return { id: `feature-${name}`, projectType: 'feature', name, source, usage: 'review', isBuiltIn: false, isEnabled: true };
}

describe('findProjectSkills', () => {
  itParam(
    'finds ${value.label}',
    [
      {
        label: 'a repository skill in the worktree of the project',
        skill: buildAddedReview('spec-review', { kind: 'repository', path: '.claude/skills/spec-review' }),
        writtenFile: 'worktree/.claude/skills/spec-review/SKILL.md',
        expectedPath: 'worktree/.claude/skills/spec-review/SKILL.md',
      },
      {
        label: 'a GitHub skill in the synced folders',
        skill: buildAddedReview('security-review', { kind: 'github', repo: 'acme/skills', ref: 'main', path: 'security' }),
        writtenFile: 'skills/feature-security-review/SKILL.md',
        expectedPath: 'skills/feature-security-review/SKILL.md',
      },
      {
        label: 'a plugin skill in Claude Code',
        skill: buildAddedReview('security-review', { kind: 'plugin' }),
        writtenFile: null,
        expectedPath: PLUGIN_SKILL_PATH,
      },
      {
        label: 'no path for a repository skill missing from the worktree',
        skill: buildAddedReview('spec-review', { kind: 'repository', path: '.claude/skills/spec-review' }),
        writtenFile: null,
        expectedPath: null,
      },
    ],
    ({ skill, writtenFile, expectedPath }) => {
      const directory = createTemporaryDirectory();
      if (writtenFile) {
        fs.mkdirSync(path.dirname(path.join(directory, writtenFile)), { recursive: true });
        fs.writeFileSync(path.join(directory, writtenFile), '# Skill');
      }
      const skillFinder = createTestSkillFinder(directory, { pluginSkillPaths: { 'security-review': PLUGIN_SKILL_PATH } });
      skillFinder.coreSkills.saveAddedSkills('feature', [skill]);
      skillFinder.coreSkills.saveDisabledSkillIds('feature', BUILT_IN_REVIEW_IDS);
      const project = generateProject({ type: 'feature', worktreePath: path.join(directory, 'worktree') });

      const skills = findProjectSkills({ ...skillFinder, system: createSystemGateway() }, project, 'review');

      const resolvedExpectedPath = expectedPath && !expectedPath.startsWith('/') ? path.join(directory, expectedPath) : expectedPath;
      assert.deepEqual(
        skills.map(({ skill: { name }, skillPath }) => [name, skillPath]),
        [[skill.name, resolvedExpectedPath]],
      );
    },
  );

  itParam(
    'finds ${value.label}',
    [
      {
        label: "the project's own copy of a built-in repository skill, before the copy shipped with devaim",
        writtenFile: 'worktree/.claude/skills/functional-review/SKILL.md',
        bundledSkillNames: ['functional-review'],
        expectedPath: 'worktree/.claude/skills/functional-review/SKILL.md',
      },
      {
        label: 'the copy shipped with devaim of a built-in repository skill that the worktree does not hold',
        writtenFile: null,
        bundledSkillNames: ['functional-review'],
        expectedPath: 'bundled-app/skills/functional-review/SKILL.md',
      },
      {
        label: 'no path for a built-in repository skill that neither the worktree nor devaim holds',
        writtenFile: null,
        bundledSkillNames: [],
        expectedPath: null,
      },
    ],
    ({ writtenFile, bundledSkillNames, expectedPath }) => {
      const directory = createTemporaryDirectory();
      if (writtenFile) {
        fs.mkdirSync(path.dirname(path.join(directory, writtenFile)), { recursive: true });
        fs.writeFileSync(path.join(directory, writtenFile), '# Skill');
      }
      const skillFinder = createTestSkillFinder(directory, { bundledSkillNames });
      const project = generateProject({ type: 'feature', worktreePath: path.join(directory, 'worktree') });

      const skills = findProjectSkills({ ...skillFinder, system: createSystemGateway() }, project, 'review');

      assert.equal(
        skills.find(({ skill }) => skill.name === 'functional-review')?.skillPath,
        expectedPath && path.join(directory, expectedPath),
      );
    },
  );

  it('never gives an added skill the copy that devaim ships of a built-in skill with the same name', () => {
    const directory = createTemporaryDirectory();
    const skillFinder = createTestSkillFinder(directory, { bundledSkillNames: ['spec-review'] });
    skillFinder.coreSkills.saveAddedSkills('feature', [
      buildAddedReview('spec-review', { kind: 'repository', path: '.claude/skills/spec-review' }),
    ]);
    skillFinder.coreSkills.saveDisabledSkillIds('feature', BUILT_IN_REVIEW_IDS);
    const project = generateProject({ type: 'feature', worktreePath: path.join(directory, 'worktree') });

    const skills = findProjectSkills({ ...skillFinder, system: createSystemGateway() }, project, 'review');

    assert.deepEqual(
      skills.map(({ skill: { name }, skillPath }) => [name, skillPath]),
      [['spec-review', null]],
    );
  });

  it('reads a skill of devaim from the copy shipped with the app, never from a copy that an older devaim synced', () => {
    const directory = createTemporaryDirectory();
    const skillFinder = createTestSkillFinder(directory, { bundledSkillNames: ['investigation-fundamentals'] });
    const syncedCopy = path.join(directory, 'skills', 'bug-investigation-fundamentals', 'SKILL.md');
    fs.mkdirSync(path.dirname(syncedCopy), { recursive: true });
    fs.writeFileSync(syncedCopy, '# investigation-fundamentals, synced by an older devaim');
    const project = generateProject({ type: 'bug', worktreePath: path.join(directory, 'worktree') });

    const skills = findProjectSkills({ ...skillFinder, system: createSystemGateway() }, project, 'brief');

    assert.equal(
      skills.find(({ skill }) => skill.name === 'investigation-fundamentals')?.skillPath,
      path.join(directory, 'bundled-app', 'skills', 'investigation-fundamentals', 'SKILL.md'),
    );
  });

  it('keeps to the turned-on skills of the type and use of the project', () => {
    const directory = createTemporaryDirectory();
    const skillFinder = createTestSkillFinder(directory);
    skillFinder.coreSkills.saveDisabledSkillIds('feature', ['feature-fresh-review']);
    const project = generateProject({ type: 'feature', worktreePath: path.join(directory, 'worktree') });

    const reviewSkills = findProjectSkills({ ...skillFinder, system: createSystemGateway() }, project, 'review');
    const briefSkills = findProjectSkills({ ...skillFinder, system: createSystemGateway() }, project, 'brief');

    assert.deepEqual(
      reviewSkills.map(({ skill }) => skill.name),
      ['functional-review', 'accessibility-check', 'ui-regression-hunt'],
    );
    assert.deepEqual(
      briefSkills.map(({ skill }) => skill.name),
      ['feature-fundamentals'],
    );
  });
});
