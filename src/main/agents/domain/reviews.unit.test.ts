import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { buildReview, buildReviewPrompt } from './reviews.ts';

describe('buildReviewPrompt', () => {
  it('points a review at the instructions devaim found, not at another copy of its skill', () => {
    const review = buildReview('fresh-review');
    const project = generateProject();

    const prompt = buildReviewPrompt(review, { project, baseBranch: 'dev', skillPath: '/skills/fresh-review/SKILL.md' });

    assert.match(
      prompt,
      /Follow the fresh-review instructions in \/skills\/fresh-review\/SKILL\.md, not another copy of the fresh-review skill\./,
    );
  });

  itParam(
    'tells a review where the issue is ${value.label}',
    [
      {
        label: 'when the project has one',
        issue: { source: 'github', key: 'acme/demo#7', number: 7, title: 'Rename a list', url: 'https://github.com/acme/demo/issues/7' },
        isTold: true,
      },
      {
        label: 'only when the project has one, not for a project made from a title',
        issue: { source: 'none', key: '', number: null, title: 'Tidy the lists', url: '' },
        isTold: false,
      },
    ] as const,
    ({ issue, isTold }) => {
      const review = buildReview('functional-review');
      const project = generateProject({ issue });

      const prompt = buildReviewPrompt(review, { project, baseBranch: 'dev', skillPath: '/skills/functional-review/SKILL.md' });

      assert.equal(prompt.includes('The issue is in .devaim/issue.md.'), isTold);
    },
  );

  it('asks a review to write its report in its own file', () => {
    const review = buildReview('fresh-review');
    const project = generateProject();

    const prompt = buildReviewPrompt(review, { project, baseBranch: 'dev', skillPath: '/skills/fresh-review/SKILL.md' });

    assert.match(prompt, /\.devaim\/reviews\/fresh-review\.md/);
  });

  it('tells a review never to post, since the user publishes the report', () => {
    const review = buildReview('functional-review');
    const project = generateProject();

    const prompt = buildReviewPrompt(review, { project, baseBranch: 'dev', skillPath: '/skills/functional-review/SKILL.md' });

    assert.match(prompt, /Do not post anything on GitHub or Trello: I publish the report myself from devaim\./);
  });

  it('asks the functional review to save its screenshots next to its report, with relative links', () => {
    const review = buildReview('functional-review');
    const project = generateProject();

    const prompt = buildReviewPrompt(review, { project, baseBranch: 'dev', skillPath: '/skills/functional-review/SKILL.md' });

    assert.match(
      prompt,
      /Save each screenshot in \.devaim\/reviews\/functional-review\/ and show it in the report with a link relative to the report, such as !\[The new button\]\(functional-review\/new-button\.png\)\.$/,
    );
  });
});

describe('buildReview', () => {
  itParam(
    'names the ${value.skillName} review ${value.label}',
    [
      { label: 'with its key', skillName: 'fresh-review', expectedLabel: { key: 'domain.reviews.freshReview.label', params: {} } },
      { label: 'with its skill name, never looked up', skillName: 'security-review', expectedLabel: { raw: 'security-review' } },
    ],
    ({ skillName, expectedLabel }) => {
      const review = buildReview(skillName);

      assert.deepEqual({ id: review.id, label: review.label }, { id: skillName, label: expectedLabel });
    },
  );

  it('gives a skill added by the user a generic focus', () => {
    const review = buildReview('security-review');

    assert.equal(review.focus, 'domain.reviews.otherSkill.focus');
  });
});
