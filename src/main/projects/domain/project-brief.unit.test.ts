import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { buildDevaimFilePath } from './devaim-files.ts';
import { buildInvestigationTemplate, buildProjectBrief } from './project-brief.ts';

describe('buildProjectBrief', () => {
  it('writes a bug brief that forbids posting and points to the status file', () => {
    const project = generateProject({ type: 'bug' });

    const brief = buildProjectBrief(project, { skills: [] });

    assert.match(brief, /do not post anything on GitHub or Trello/i);
    assert.match(brief, /\.devaim\/investigation-status\.json/);
  });

  it('tells the agent of a DRI project where to save the images of a Confluence page, once it has pages', () => {
    const briefs = ['100', null].map((confluencePageId) =>
      buildProjectBrief(generateProject({ type: 'dri', confluencePageId }), { skills: [] }),
    );

    const hasFolder = briefs.map((brief) => brief.includes('`.devaim/confluence/media/<page id>/`'));

    assert.deepEqual(hasFolder, [true, false]);
  });

  it('asks a bug investigation to fill the Markdown details of each fix', () => {
    const project = generateProject({ type: 'bug' });

    const brief = buildProjectBrief(project, { skills: [] });

    assert.match(brief, /- `details`: fill it for each fix, in Markdown: the files to change, the steps, the tests and the trade-offs\./);
  });

  it('shows the details of a fix in the status file example of a bug investigation', () => {
    const project = generateProject({ type: 'bug' });

    const brief = buildProjectBrief(project, { skills: [] });

    assert.match(brief, /"details": "## Files to change\\n\\n- `path\/to\/file\.ts`: what changes\./);
  });

  itParam(
    'lists the skills of a ${value.type} project with their paths, and the missing ones',
    [{ type: 'bug' }, { type: 'dri' }, { type: 'free' }] as const,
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

  itParam(
    'points the brief of a ${value.type} project to its issue and to the issue file',
    [{ type: 'bug' }, { type: 'dri' }, { type: 'feature' }, { type: 'free' }] as const,
    ({ type }) => {
      const project = generateProject({
        type,
        issue: {
          source: 'github',
          key: 'acme/demo#101',
          number: 101,
          title: 'CSV import ignores the row limit',
          url: 'https://github.com/acme/demo/issues/101',
        },
      });

      const brief = buildProjectBrief(project, { skills: [] });

      assert.match(brief, /^Issue: https:\/\/github\.com\/acme\/demo\/issues\/101$/m);
      assert.match(brief, /^The issue and its comments are in `\.devaim\/issue\.md`\.$/m);
    },
  );

  it('asks the agent of a free project what I want, after it reads the issue', () => {
    const project = generateProject({ type: 'free' });

    const brief = buildProjectBrief(project, { skills: [] });

    assert.match(brief, /1\. Read the issue in `\.devaim\/issue\.md`, then the code it touches\./);
    assert.match(brief, /2\. Before you change anything, ask me what I want\. Ask one question at a time\./);
    assert.match(brief, /Do not post anything on GitHub or Trello\./);
  });

  it('leaves the issue out of the brief of a free project that has none', () => {
    const project = generateProject({
      type: 'free',
      issue: { source: 'none', key: '', number: null, title: 'Spike on the cache layer', url: '' },
    });

    const brief = buildProjectBrief(project, { skills: [] });

    assert.doesNotMatch(brief, /^Issue:/m);
    assert.doesNotMatch(brief, /issue\.md/);
    assert.match(brief, /^Title: Spike on the cache layer$/m);
    assert.match(brief, /1\. Read the code that the title is about\./);
  });

  it('lists the brief skills of a feature project too', () => {
    const project = generateProject({ type: 'feature' });

    const brief = buildProjectBrief(project, {
      skills: [{ name: 'feature-fundamentals', skillPath: '/skills/feature-fundamentals/SKILL.md' }],
    });

    assert.match(brief, /- `feature-fundamentals`: `\/skills\/feature-fundamentals\/SKILL\.md`/);
  });

  it('keeps feature plan revisions in the primary worktree when the agent moves', () => {
    const project = generateProject({ type: 'feature', worktreePath: '/worktrees/primary project' });

    const brief = buildProjectBrief(project, { skills: [] });

    assert.ok(brief.includes(JSON.stringify(buildDevaimFilePath(project, 'plan.md'))));
    assert.match(brief, /update that same file even when working in another worktree/);
  });
});

describe('buildInvestigationTemplate', () => {
  it('has a section for the root cause', () => {
    const project = generateProject({ type: 'bug' });

    const template = buildInvestigationTemplate(project);

    assert.match(template, /## Root cause/);
  });
});
