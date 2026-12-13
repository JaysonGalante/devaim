import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateProject } from '#test-support/generators/project.ts';
import { buildReviewPrompt, findReview } from './reviews.ts';

describe('buildReviewPrompt', () => {
  it('asks a review to write its report and never post', () => {
    const review = findReview('fresh-review');
    const project = generateProject();

    const prompt = buildReviewPrompt(review, { project, baseBranch: 'dev', skillPath: '/skills/fresh-review/SKILL.md' });

    assert.match(prompt, /\.devaim\/reviews\/fresh-review\.md/);
    assert.match(prompt, /Do not post anything on GitHub/);
  });
});

describe('findReview', () => {
  it('refuses an unknown review', () => {
    const act = () => findReview('unknown');

    assert.throws(act);
  });
});
