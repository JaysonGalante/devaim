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
  onError?: AppErrorListener,
): (error: unknown, instance: ComponentPublicInstance | null, info: string) => void {
  return (error, _instance, info) => {
    const record: AppErrorRecord = {
      text: describeError(error),
      info,
      cause: error,
    };
    onError?.(record);
    console.error(`[devaim:vue] ${info}`, error);
  };
}
