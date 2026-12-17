import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import type { CoreSkillDraft } from '#shared/contract';
import { BUILT_IN_SKILLS, buildCoreSkill } from './core-skills.ts';

const GITHUB_SOURCE = { kind: 'github', repo: 'acme/skills', ref: 'main', path: 'skills/bug-triage' } as const;
const GITHUB_DRAFT: CoreSkillDraft = { projectType: 'bug', name: 'bug-triage', source: GITHUB_SOURCE, usage: 'brief' };

describe('BUILT_IN_SKILLS', () => {
  it('holds the skills of devaim and the skills used before they could be configured', () => {
    const skills = BUILT_IN_SKILLS.map(({ projectType, name, source, usage }) => `${projectType} ${name} ${source.kind} ${usage}`);

    assert.deepEqual(skills, [
      'bug investigation-fundamentals github brief',
      'bug investigate-bug repository brief',
      'dri dri-fundamentals github brief',
      'feature feature-fundamentals github brief',
      'feature functional-review repository review',
      'feature accessibility-check repository review',
      'feature fresh-review github review',
      'feature ui-regression-hunt repository review',
    ]);
  });

  it('syncs the skills of devaim from the skills folder of the devaim repository, on its default branch', () => {
    const devaimSkills = BUILT_IN_SKILLS.filter(({ source }) => source.kind === 'github');

    assert.deepEqual(
      devaimSkills.map(({ source }) => source),
      ['investigation-fundamentals', 'dri-fundamentals', 'feature-fundamentals', 'fresh-review'].map((name) => ({
        kind: 'github',
        repo: 'JaysonGalante/devaim',
        ref: '',
        path: `skills/${name}`,
      })),
    );
  });
});

describe('buildCoreSkill', () => {
  it('builds the id from the project type and the name, and trims the source', () => {
    const draft: CoreSkillDraft = {
      ...GITHUB_DRAFT,
      source: { kind: 'github', repo: ' acme/skills ', ref: 'main', path: './skills/bug-triage/' },
    };

    const skill = buildCoreSkill(draft, []);

    assert.deepEqual(skill, {
      id: 'bug-bug-triage',
      projectType: 'bug',
      name: 'bug-triage',
      source: { kind: 'github', repo: 'acme/skills', ref: 'main', path: 'skills/bug-triage' },
      usage: 'brief',
      isBuiltIn: false,
      isEnabled: true,
    });
  });

  it('places a repository skill in .claude/skills when its folder is left empty', () => {
    const skill = buildCoreSkill({ projectType: 'dri', name: 'spec-audit', source: { kind: 'repository', path: ' ' }, usage: 'brief' }, []);

    assert.deepEqual(skill.source, { kind: 'repository', path: '.claude/skills/spec-audit' });
  });

  itParam(
    'refuses ${value.label}',
    [
      { label: 'a name with spaces', draft: { ...GITHUB_DRAFT, name: 'bug triage' }, expected: /errors\.skills\.invalidName/ },
      {
        label: 'a folder outside the repository',
        draft: { ...GITHUB_DRAFT, source: { ...GITHUB_SOURCE, path: '../secrets' } },
        expected: /errors\.skills\.invalidFolder/,
      },
      {
        label: 'an absolute folder',
        draft: { projectType: 'bug', name: 'bug-triage', source: { kind: 'repository', path: '/etc/skills' }, usage: 'brief' },
        expected: /errors\.skills\.invalidFolder/,
      },
      {
        label: 'a repository without its owner',
        draft: { ...GITHUB_DRAFT, source: { ...GITHUB_SOURCE, repo: 'skills' } },
        expected: /errors\.skills\.invalidRepository/,
      },
      {
        label: 'a branch with a space',
        draft: { ...GITHUB_DRAFT, source: { ...GITHUB_SOURCE, ref: 'feature x' } },
        expected: /errors\.skills\.invalidRef/,
      },
      {
        label: 'an unknown project type',
        draft: { ...GITHUB_DRAFT, projectType: 'epic' as CoreSkillDraft['projectType'] },
        expected: /The skill draft is not valid/,
      },
    ] as Array<{ label: string; draft: CoreSkillDraft; expected: RegExp }>,
    ({ draft, expected }) => {
      const act = () => buildCoreSkill(draft, []);

      assert.throws(act, expected);
    },
  );

  it('keeps an empty branch, which means the default branch of the repository', () => {
    const skill = buildCoreSkill({ ...GITHUB_DRAFT, source: { ...GITHUB_SOURCE, ref: ' ' } }, []);

    assert.deepEqual(skill.source, { kind: 'github', repo: 'acme/skills', ref: '', path: 'skills/bug-triage' });
  });

  itParam(
    'uses a ${value.projectType} skill ${value.expectedUsage}',
    [
      { projectType: 'feature', usage: 'review', expectedUsage: 'review' },
      { projectType: 'bug', usage: 'review', expectedUsage: 'brief' },
    ] as const,
    ({ projectType, usage, expectedUsage }) => {
      const skill = buildCoreSkill({ ...GITHUB_DRAFT, projectType, usage }, []);

      assert.equal(skill.usage, expectedUsage);
    },
  );

  it('refuses a skill the project type already has', () => {
    const existingSkill = buildCoreSkill(GITHUB_DRAFT, []);

    const act = () => buildCoreSkill({ ...GITHUB_DRAFT, source: { kind: 'plugin' } }, [existingSkill]);

    assert.throws(act, /errors\.skills\.skillTaken/);
  });
});
