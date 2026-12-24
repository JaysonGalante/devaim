import { describe, expect, it } from 'vitest';
import { generateReview } from '#test-support/generators/review.ts';
import { changeSession, listReviewRows, startSession } from './review-list.ts';

const [FIRST, SECOND, THIRD] = [generateReview({ id: 'first' }), generateReview({ id: 'second' }), generateReview({ id: 'third' })];

describe('listReviewRows', () => {
  it('lists the reviews of the project in their order, with the sessions of those that the user ran', () => {
    const rows = listReviewRows([FIRST, SECOND], [{ review: SECOND, state: 'running' }]);

    expect(rows).toEqual([
      { review: FIRST, session: null, isListed: true },
      { review: SECOND, session: 'running', isListed: true },
    ]);
  });

  it('keeps last the reviews that left the project since the user ran them', () => {
    const rows = listReviewRows(
      [SECOND],
      [
        { review: FIRST, state: 'ended' },
        { review: SECOND, state: 'running' },
        { review: THIRD, state: 'starting' },
      ],
    );

    expect(rows).toEqual([
      { review: SECOND, session: 'running', isListed: true },
      { review: FIRST, session: 'ended', isListed: false },
      { review: THIRD, session: 'starting', isListed: false },
    ]);
  });

  it('gives a review as the project has it now, not as it was when the user ran it', () => {
    const rows = listReviewRows([{ ...FIRST, isAvailable: false }], [{ review: FIRST, state: 'ended' }]);

    expect(rows).toEqual([{ review: { ...FIRST, isAvailable: false }, session: 'ended', isListed: true }]);
  });
});

describe('the sessions of the reviews', () => {
  it('start in the order of their first run, and keep their place when a review runs again', () => {
    const sessions = [FIRST, SECOND].reduce(startSession, []);

    const again = startSession(changeSession(sessions, 'first', 'ended'), FIRST);

    expect(again).toEqual([
      { review: FIRST, state: 'starting' },
      { review: SECOND, state: 'starting' },
    ]);
  });

  it('change one at a time', () => {
    const sessions = [FIRST, SECOND].reduce(startSession, []);

    expect(changeSession(sessions, 'second', 'running')).toEqual([
      { review: FIRST, state: 'starting' },
      { review: SECOND, state: 'running' },
    ]);
  });
});
