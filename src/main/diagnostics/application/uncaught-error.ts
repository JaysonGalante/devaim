import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import { describeError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';

// An error that nothing caught, in the main process. The agents go on until the user chooses, as many such errors do no
// harm. devaim asks once: an error that comes back each second would never let the user work.
export function createUncaughtErrorHandler({
  confirmation,
  restart,
}: {
  confirmation: Confirmation;
  restart: () => void;
}): (error: unknown) => Promise<void> {
  let hasAsked = false;
  return async (error) => {
    console.error('Nothing caught this error:', error);
    if (hasAsked) return;
    hasAsked = true;
    const isRestarting = await confirmation.confirm({
      message: text('diagnostics.uncaughtError.title'),
      details: [describeError(error), text('diagnostics.uncaughtError.hint')],
      confirmLabel: text('diagnostics.uncaughtError.restart'),
      cancelLabel: text('diagnostics.uncaughtError.keepWorking'),
    });
    if (isRestarting) restart();
  };
}
