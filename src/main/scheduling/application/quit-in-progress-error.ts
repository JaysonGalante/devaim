import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';

const QUIT_IN_PROGRESS = text('errors.scheduling.quitting');

export class QuitInProgressError extends UserFacingError {
  constructor() {
    super(QUIT_IN_PROGRESS.key);
  }
}
