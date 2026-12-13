import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { buildReview, buildReviewPrompt } from './reviews.ts';

describe('buildReviewPrompt', () => {
  it('asks a review to write its report and never post', () => {
    const review = buildReview('fresh-review');
    const project = generateProject();

    const prompt = buildReviewPrompt(review, { project, baseBranch: 'dev', skillPath: '/skills/fresh-review/SKILL.md' });

    assert.match(prompt, /\.devaim\/reviews\/fresh-review\.md/);
    assert.match(prompt, /Do not post anything on GitHub/);
  });
});

describe('buildReview', () => {
  itParam(
    'names the ${value.skillName} review ${value.expectedLabel}',
    [
      { skillName: 'fresh-review', expectedLabel: 'Fresh review' },
      { skillName: 'security-review', expectedLabel: 'security-review' },
    ],
    ({ skillName, expectedLabel }) => {
      const review = buildReview(skillName);

      assert.deepEqual({ id: review.id, label: review.label }, { id: skillName, label: expectedLabel });
    },
  );

  it('gives a skill added by the user a generic focus', () => {
    const review = buildReview('security-review');

    assert.equal(review.focus, 'Review the work of this branch with this skill.');
  });
});
