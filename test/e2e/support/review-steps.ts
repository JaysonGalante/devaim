import type { Locator } from 'playwright';
import type { DevaimSession } from './launch-devaim.ts';

type ReviewAction = 'Run' | 'Run again' | 'Session' | 'Report';

// The list of the reviews of the project that shows.
export function findReviewList({ page }: DevaimSession): Locator {
  return page.getByRole('region', { name: /^Reviews/ });
}

export function findReview(devaim: DevaimSession, name: string): Locator {
  return findReviewList(devaim)
    .getByRole('article')
    .filter({ has: devaim.page.getByRole('heading', { name, exact: true }) });
}

// A button of a review. Its accessible name also names the review.
export function findReviewButton(review: Locator, action: ReviewAction): Locator {
  return review.getByRole('button', { name: new RegExp(`^${action}(:|$)`) });
}

// The session or the report of the review that the user opened last.
export function findReviewViewer({ page }: DevaimSession): Locator {
  return page.getByRole('region', { name: 'Review output' });
}
