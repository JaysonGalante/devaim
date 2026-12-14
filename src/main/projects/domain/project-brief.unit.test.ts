import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { buildInvestigationTemplate, buildProjectBrief } from './project-brief.ts';

describe('buildProjectBrief', () => {
  it('writes a bug brief that forbids posting and points to the status file', () => {
    const project = generateProject({ type: 'bug' });

    const brief = buildProjectBrief(project, { skills: [] });

    assert.match(brief, /do not post anything on GitHub or Trello/i);
    assert.match(brief, /\.devaim\/investigation-status\.json/);
  });

  itParam(
    'lists the skills of a ${value.type} project with their paths, and the missing ones',
    [{ type: 'bug' }, { type: 'dri' }] as const,
    ({ type }) => {
      const project = generateProject({ type });

      const brief = buildProjectBrief(project, {
        skills: [
          { name: 'spec-audit', skillPath: '/skills/spec-audit/SKILL.md' },
          { name: 'risk-review', skillPath: null },
        ],
      });

      assert.match(brief, /## Skills/);
      assert.match(brief, /- `spec-audit`: `\/skills\/spec-audit\/SKILL\.md`/);
      assert.match(brief, /- `risk-review`: not found on this machine\. Do without it\./);
    },
  );

  itParam(
    'asks a bug investigation to ${value.label}',
    [
      {
        label: 'follow the skills when one is found',
        skillPath: '/skills/investigate-bug/SKILL.md',
        expected:
          /with the method of the skills listed under Skills, but skip the steps that post: do not post anything on GitHub or Trello\./,
      },
      { label: 'investigate on its own when no skill is found', skillPath: null, expected: /1\. Investigate the bug\. Do not post/ },
    ],
    ({ skillPath, expected }) => {
      const project = generateProject({ type: 'bug' });

      const brief = buildProjectBrief(project, { skills: [{ name: 'investigate-bug', skillPath }] });

      assert.match(brief, expected);
    },
  );

  it('lists the brief skills of a feature project too', () => {
    const project = generateProject({ type: 'feature' });

    const brief = buildProjectBrief(project, {
      skills: [{ name: 'feature-fundamentals', skillPath: '/skills/feature-fundamentals/SKILL.md' }],
    });

    assert.match(brief, /- `feature-fundamentals`: `\/skills\/feature-fundamentals\/SKILL\.md`/);
  });
});

describe('buildInvestigationTemplate', () => {
  it('has a section for the root cause', () => {
    const project = generateProject({ type: 'bug' });

    const template = buildInvestigationTemplate(project);

    assert.match(template, /## Root cause/);
  });
});
