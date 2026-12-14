import { UserFacingError, text } from '#shared/errors.ts';

const QUIT_IN_PROGRESS = text('devaim is quitting: the task does not start.');

export class QuitInProgressError extends UserFacingError {
  constructor() {
    super(QUIT_IN_PROGRESS.key);
  }
}
