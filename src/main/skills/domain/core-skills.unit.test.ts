import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import type { CoreSkillDraft } from '#shared/contract';
import { DEFAULT_CORE_SKILLS, buildCoreSkill } from './core-skills.ts';

const GITHUB_SOURCE = { kind: 'github', repo: 'acme/skills', ref: 'main', path: 'skills/bug-triage' } as const;
const GITHUB_DRAFT: CoreSkillDraft = { projectType: 'bug', name: 'bug-triage', source: GITHUB_SOURCE };

describe('DEFAULT_CORE_SKILLS', () => {
  it('holds the skills devaim used before they could be configured', () => {
    const skills = DEFAULT_CORE_SKILLS.map(({ projectType, name, source }) => `${projectType} ${name} ${source.kind}`);

    assert.deepEqual(skills, [
      'bug investigate-bug repository',
      'feature functional-review repository',
      'feature accessibility-check repository',
      'feature fresh-review plugin',
      'feature ui-regression-hunt repository',
    ]);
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
    });
  });

  it('places a repository skill in .claude/skills when its folder is left empty', () => {
    const skill = buildCoreSkill({ projectType: 'dri', name: 'spec-audit', source: { kind: 'repository', path: ' ' } }, []);

    assert.deepEqual(skill.source, { kind: 'repository', path: '.claude/skills/spec-audit' });
  });

  itParam(
    'refuses ${value.label}',
    [
      { label: 'a name with spaces', draft: { ...GITHUB_DRAFT, name: 'bug triage' }, expected: /lowercase letters, digits and dashes/ },
      {
        label: 'a folder outside the repository',
        draft: { ...GITHUB_DRAFT, source: { ...GITHUB_SOURCE, path: '../secrets' } },
        expected: /a path inside the repository/,
      },
      {
        label: 'an absolute folder',
        draft: { projectType: 'bug', name: 'bug-triage', source: { kind: 'repository', path: '/etc/skills' } },
        expected: /a path inside the repository/,
      },
      {
        label: 'a repository without its owner',
        draft: { ...GITHUB_DRAFT, source: { ...GITHUB_SOURCE, repo: 'skills' } },
        expected: /written owner\/name/,
      },
      {
        label: 'a branch with a space',
        draft: { ...GITHUB_DRAFT, source: { ...GITHUB_SOURCE, ref: 'feature x' } },
        expected: /branch, tag or commit/,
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

  it('refuses a skill the project type already has', () => {
    const existingSkill = buildCoreSkill(GITHUB_DRAFT, []);

    const act = () => buildCoreSkill({ ...GITHUB_DRAFT, source: { kind: 'plugin' } }, [existingSkill]);

    assert.throws(act, /already has the \{name\} skill/);
  });
});
