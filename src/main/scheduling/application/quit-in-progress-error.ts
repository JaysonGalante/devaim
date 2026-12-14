import { UserFacingError, text } from '#shared/errors.ts';

const QUIT_IN_PROGRESS = text('errors.scheduling.quitting');

export class QuitInProgressError extends UserFacingError {
  constructor() {
    super(QUIT_IN_PROGRESS.key);
  }
}
