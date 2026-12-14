import { type BrowserWindow, dialog } from 'electron';
import { type TranslatableText, text } from '#shared/errors.ts';

export interface ConfirmationRequest {
  message: TranslatableText;
  details?: TranslatableText[];
  confirmLabel: TranslatableText;
}

export interface Confirmation {
  confirm(request: ConfirmationRequest): Promise<boolean>;
}

export function createConfirmationDialog(window: BrowserWindow, translateText: (text: TranslatableText) => string): Confirmation {
  return {
    async confirm({ message, details = [], confirmLabel }) {
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning',
        buttons: [translateText(confirmLabel), translateText(text('common.cancel'))],
        defaultId: 1,
        cancelId: 1,
        message: translateText(message),
        detail: details.map(translateText).join('\n\n'),
      });
      return response === 0;
    },
  };
}
