import { type BrowserWindow, dialog } from 'electron';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { type Text, type TranslatableText, text } from '#shared/i18n/text.ts';

export interface ConfirmationRequest {
  message: TranslatableText;
  details?: Text[];
  confirmLabel: TranslatableText;
}

export interface Confirmation {
  confirm(request: ConfirmationRequest): Promise<boolean>;
}

export function createConfirmationDialog(window: BrowserWindow, fetchLanguage: () => Language): Confirmation {
  return {
    async confirm({ message, details = [], confirmLabel }) {
      const renderText = createTextRenderer(fetchLanguage());
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning',
        buttons: [renderText(confirmLabel), renderText(text('common.cancel'))],
        defaultId: 1,
        cancelId: 1,
        message: renderText(message),
        detail: details.map(renderText).join('\n\n'),
      });
      return response === 0;
    },
  };
}
