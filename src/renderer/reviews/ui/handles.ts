import type { FocusableControl } from '#renderer/shared/widgets/index.ts';

// What a view asks of a screen of the reviews through its template ref.

export interface ReviewRowHandle {
  // The button that opens the session of the review.
  findSessionButton(): FocusableControl | undefined;
}

export interface ReviewsPanelHandle {
  findSessionButton(reviewId: string): FocusableControl | undefined;
}

export interface ReviewSessionHandle {
  // Runs the review from the start, and gives the focus to its session.
  run(): Promise<void>;
  focus(): void;
}
