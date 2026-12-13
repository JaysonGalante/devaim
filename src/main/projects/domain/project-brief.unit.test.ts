import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { buildInvestigationTemplate, buildProjectBrief } from './project-brief.ts';

describe('buildProjectBrief', () => {
  it('writes a bug brief that forbids posting and points to the status file', () => {
    const project = generateProject({ type: 'bug' });

    const brief = buildProjectBrief(project, { hasInvestigateBugSkill: true });

    assert.match(brief, /investigate-bug/);
    assert.match(brief, /do not post anything on GitHub or Trello/);
    assert.match(brief, /\.devaim\/investigation-status\.json/);
  });
});

describe('buildInvestigationTemplate', () => {
  it('has a section for the root cause', () => {
    const project = generateProject({ type: 'bug' });

    const template = buildInvestigationTemplate(project);

    assert.match(template, /## Root cause/);
  });
});
