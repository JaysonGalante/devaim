import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe } from 'node:test';
import { createSystemGateway } from '#main/shared/infrastructure/system.ts';
import type { CoreSkill } from '#shared/contract';
import { createTestSkillFinder } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { findProjectSkills } from './find-core-skills.ts';

const PLUGIN_SKILL_PATH = '/plugins/review-tools/skills/fresh-review/SKILL.md';

describe('findProjectSkills', () => {
  itParam(
    'finds ${value.label}',
    [
      {
        label: 'a repository skill in the worktree of the project',
        skill: {
          id: 'feature-functional-review',
          projectType: 'feature',
          name: 'functional-review',
          source: { kind: 'repository', path: '.claude/skills/functional-review' },
        },
        writtenFile: 'worktree/.claude/skills/functional-review/SKILL.md',
        expectedPath: 'worktree/.claude/skills/functional-review/SKILL.md',
      },
      {
        label: 'a GitHub skill in the synced folders',
        skill: {
          id: 'feature-security-review',
          projectType: 'feature',
          name: 'security-review',
          source: { kind: 'github', repo: 'acme/skills', ref: 'main', path: 'security' },
        },
        writtenFile: 'skills/feature-security-review/SKILL.md',
        expectedPath: 'skills/feature-security-review/SKILL.md',
      },
      {
        label: 'a plugin skill in Claude Code',
        skill: { id: 'feature-fresh-review', projectType: 'feature', name: 'fresh-review', source: { kind: 'plugin' } },
        writtenFile: null,
        expectedPath: PLUGIN_SKILL_PATH,
      },
      {
        label: 'no path for a repository skill missing from the worktree',
        skill: {
          id: 'feature-ui-regression-hunt',
          projectType: 'feature',
          name: 'ui-regression-hunt',
          source: { kind: 'repository', path: '.claude/skills/ui-regression-hunt' },
        },
        writtenFile: null,
        expectedPath: null,
      },
    ] as Array<{ label: string; skill: CoreSkill; writtenFile: string | null; expectedPath: string | null }>,
    ({ skill, writtenFile, expectedPath }) => {
      const directory = createTemporaryDirectory();
      if (writtenFile) {
        fs.mkdirSync(path.dirname(path.join(directory, writtenFile)), { recursive: true });
        fs.writeFileSync(path.join(directory, writtenFile), '# Skill');
      }
      const skillFinder = createTestSkillFinder(directory, { pluginSkillPaths: { 'fresh-review': PLUGIN_SKILL_PATH } });
      skillFinder.coreSkills.saveSkillsOfType('feature', [skill]);
      const project = generateProject({ type: 'feature', worktreePath: path.join(directory, 'worktree') });

      const skills = findProjectSkills({ ...skillFinder, system: createSystemGateway() }, project);

      const resolvedExpectedPath = expectedPath && !expectedPath.startsWith('/') ? path.join(directory, expectedPath) : expectedPath;
      assert.deepEqual(
        skills.map(({ skill: { name }, skillPath }) => [name, skillPath]),
        [[skill.name, resolvedExpectedPath]],
      );
    },
  );

  itParam('keeps to the skills of a ${value} project', ['bug', 'dri'] as const, (projectType) => {
    const directory = createTemporaryDirectory();
    const skillFinder = createTestSkillFinder(directory);
    const project = generateProject({ type: projectType, worktreePath: path.join(directory, 'worktree') });

    const skills = findProjectSkills({ ...skillFinder, system: createSystemGateway() }, project);

    assert.deepEqual(
      skills.map(({ skill }) => skill.projectType),
      projectType === 'bug' ? ['bug'] : [],
    );
  });
});
