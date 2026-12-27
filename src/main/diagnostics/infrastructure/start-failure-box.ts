import { dialog } from 'electron';
import { describeError } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { joinTexts, text } from '#shared/i18n/text.ts';

// Waits until the user closes it. Unlike the other dialogs, it needs neither a window nor the end of the start.
export function showStartFailure(error: unknown, { language, logFolder }: { language: Language; logFolder: string }): void {
  const renderText = createTextRenderer(language);
  const details = joinTexts([describeError(error), text('diagnostics.startFailure.hint', { folder: logFolder })], '\n\n');
  dialog.showErrorBox(renderText(text('app.start.failed')), renderText(details));
}
