import type { ComponentPublicInstance } from 'vue';
import { describeError } from '#shared/errors.ts';
import type { TranslatableText } from '#shared/i18n/text.ts';

export interface AppErrorRecord {
  readonly text: TranslatableText;
  readonly info: string;
  readonly cause: unknown;
}

export type AppErrorListener = (record: AppErrorRecord) => void;

export function createErrorHandler(
  onError: AppErrorListener,
): (error: unknown, instance: ComponentPublicInstance | null, info: string) => void {
  return (error, _instance, info) => {
    onError({ text: describeError(error), info, cause: error });
    console.error(`[devaim:vue] ${info}`, error);
  };
}

// The errors that Vue does not see: a promise that fails with nothing waiting for it, such as a link that the browser
// cannot open, or a listener of a widget that throws. The browser writes them to the console itself. An event without an
// error is only a warning of the browser, as when a ResizeObserver takes more than one frame.
export function listenToWindowErrors(onError: AppErrorListener): () => void {
  const onRejection = ({ type, reason }: PromiseRejectionEvent): void => {
    onError({ text: describeError(reason), info: type, cause: reason });
  };
  const onThrow = ({ type, error }: ErrorEvent): void => {
    if (error) onError({ text: describeError(error), info: type, cause: error });
  };
  window.addEventListener('unhandledrejection', onRejection);
  window.addEventListener('error', onThrow);
  return () => {
    window.removeEventListener('unhandledrejection', onRejection);
    window.removeEventListener('error', onThrow);
  };
}
