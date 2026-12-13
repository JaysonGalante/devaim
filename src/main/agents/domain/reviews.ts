import type { Project } from '../../../shared/contract/projects.ts';

export interface Review {
  id: string;
  label: string;
  skill: string;
  origin: 'repository' | 'plugin';
  focus: string;
}

export const REVIEWS: Review[] = [
  {
    id: 'functional-review',
    label: 'Functional review',
    skill: 'functional-review',
    origin: 'repository',
    focus: 'Review the change in the running app, as a user would. Ask me before you create or change a test container.',
  },
  {
    id: 'accessibility-check',
    label: 'Accessibility check',
    skill: 'accessibility-check',
    origin: 'repository',
    focus: 'Check each UI component that the branch changes against WCAG 2.2 AA.',
  },
  {
    id: 'fresh-review',
    label: 'Fresh review',
    skill: 'fresh-review',
    origin: 'plugin',
    focus: 'Review the pull request of this branch with fresh eyes, as if you never saw the work. Find it with `gh pr view`.',
  },
  {
    id: 'ui-regression-hunt',
    label: 'UI regression hunt',
    skill: 'ui-regression-hunt',
    origin: 'repository',
    focus: 'Hunt for UI regressions that the branch can cause on other screens.',
  },
];

export function findReview(reviewId: string): Review {
  const review = REVIEWS.find((candidate) => candidate.id === reviewId);
  if (!review) throw new Error(`Unknown review ${reviewId}.`);
  return review;
}

export function buildReviewPrompt(
  review: Review,
  { project, baseBranch, skillPath }: { project: Project; baseBranch: string; skillPath: string },
): string {
  return [
    `Review the work on branch ${project.branch}, compared with origin/${baseBranch}.`,
    `Use the ${review.skill} skill: its instructions are in ${skillPath}.`,
    review.focus,
    `Do not post anything on GitHub. Write your report in .devaim/reviews/${review.id}.md:`,
    'a one-line verdict first, then the findings, most severe first.',
  ].join(' ');
}
