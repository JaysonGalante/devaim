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
