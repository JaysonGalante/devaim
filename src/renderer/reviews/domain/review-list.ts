import type { ReviewSummary } from '#shared/contract';

// Where the session of a review stands. A review that could not start is not started. One whose agent finished has ended,
// even while its terminal is still open: it runs again once the user writes to the agent.
export type SessionState = 'not-started' | 'starting' | 'running' | 'ended';

// A review that the user ran since the project opened, with its session.
export interface ReviewSession {
  readonly review: ReviewSummary;
  readonly state: SessionState;
}

export interface ReviewRow {
  readonly review: ReviewSummary;
  // Null until the user runs the review.
  readonly session: SessionState | null;
  // Whether the review is still one of the project. A review that is not keeps its row for its session.
  readonly isListed: boolean;
}

// The part of a review that the user opened last.
export interface OpenPart {
  // As it was then: the report stays open when the review leaves the project.
  readonly review: ReviewSummary;
  readonly part: 'session' | 'report';
}

// The reviews of the project, then those that left it since the user ran them.
export function listReviewRows(reviews: readonly ReviewSummary[], sessions: readonly ReviewSession[]): ReviewRow[] {
  const listed = reviews.map((review) => ({ review, session: findSession(sessions, review.id)?.state ?? null, isListed: true }));
  const others = sessions
    .filter(({ review }) => !reviews.some(({ id }) => id === review.id))
    .map(({ review, state }) => ({ review, session: state, isListed: false }));
  return [...listed, ...others];
}

export function findSession(sessions: readonly ReviewSession[], reviewId: string): ReviewSession | undefined {
  return sessions.find(({ review }) => review.id === reviewId);
}

// The sessions once the review starts, for the first time or again. Each one keeps its place.
export function startSession(sessions: readonly ReviewSession[], review: ReviewSummary): ReviewSession[] {
  return findSession(sessions, review.id) ? changeSession(sessions, review.id, 'starting') : [...sessions, { review, state: 'starting' }];
}

export function changeSession(sessions: readonly ReviewSession[], reviewId: string, state: SessionState): ReviewSession[] {
  return sessions.map((session) => (session.review.id === reviewId ? { ...session, state } : session));
}
