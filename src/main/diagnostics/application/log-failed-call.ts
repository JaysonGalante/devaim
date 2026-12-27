import { UserFacingError } from '#shared/errors.ts';
import type { Log } from './log.ts';

// A call of the window that failed. Its screen says why, but keeps nothing. An error that devaim foresees, such as a
// missing key, is no fault: it would only hide the others. The arguments stay out, as they can be a key or a document.
export function logFailedCall(log: Log, method: string, error: unknown): void {
  if (error instanceof UserFacingError) return;
  log.write('error', `${method}() failed:`, error);
}
