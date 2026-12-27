import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import { text } from '#shared/i18n/text.ts';

// The page of the window ended, so it cannot say it itself. The agents run in the main process: a reload shows them again.
export function createDeadPageHandler({
  confirmation,
  reload,
  quit,
}: {
  confirmation: Confirmation;
  reload: () => void;
  quit: () => void;
}): (details: { reason: string; exitCode: number }) => Promise<void> {
  return async ({ reason, exitCode }) => {
    console.error(`The page of the window ended: ${reason}, with the code ${exitCode}.`);
    const isQuitting = await confirmation.confirm({
      message: text('diagnostics.deadPage.title'),
      details: [text('diagnostics.deadPage.hint')],
      confirmLabel: text('diagnostics.deadPage.quit'),
      cancelLabel: text('diagnostics.deadPage.reload'),
    });
    if (isQuitting) quit();
    else reload();
  };
}
