import { ipcMain } from 'electron';
import {
  APP_LANGUAGE_CHANNEL,
  INVOKE_METHODS,
  type InvokeAnswer,
  type InvokeHandlers,
  SEND_METHODS,
  type SendHandlers,
} from '#shared/contract';
import { encodeErrorMessage } from '#shared/errors.ts';
import type { Language } from '#shared/i18n/languages.ts';

export function registerIpc({
  invokeHandlers,
  sendHandlers,
  fetchAppLanguage,
  onFailedCall,
}: {
  invokeHandlers: InvokeHandlers;
  sendHandlers: SendHandlers;
  fetchAppLanguage: () => Language;
  onFailedCall: (method: string, error: unknown) => void;
}): void {
  for (const method of INVOKE_METHODS) {
    const handler = invokeHandlers[method] as (...args: unknown[]) => unknown;
    ipcMain.handle(method, async (_event, args: unknown[]): Promise<InvokeAnswer> => {
      try {
        return { value: await handler(...args) };
      } catch (error) {
        onFailedCall(method, error);
        return { error: encodeErrorMessage(error) };
      }
    });
  }
  for (const method of SEND_METHODS) {
    const handler = sendHandlers[method] as (...args: unknown[]) => void;
    ipcMain.on(method, (_event, args: unknown[]) => handler(...args));
  }
  ipcMain.on(APP_LANGUAGE_CHANNEL, (event) => {
    event.returnValue = fetchAppLanguage();
  });
}
