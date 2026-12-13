import type { TranslationParams } from './i18n/translate.ts';

const USER_FACING_PREFIX = '__devaim_text__';
const REMOTE_METHOD_PREFIX = /^Error invoking remote method '[^']+': (?:Error: )?/;

export interface TranslatableText {
  key: string;
  params: TranslationParams;
}

export class UserFacingError extends Error {
  readonly text: TranslatableText;

  constructor(key: string, params: TranslationParams = {}) {
    super(key);
    this.name = 'UserFacingError';
    this.text = { key, params };
  }
}

export function text(key: string, params: TranslationParams = {}): TranslatableText {
  return { key, params };
}

export function encodeErrorMessage(error: unknown): string {
  if (error instanceof UserFacingError) return `${USER_FACING_PREFIX}${JSON.stringify(error.text)}`;
  return error instanceof Error ? error.message : String(error);
}

export function decodeErrorMessage(message: string): TranslatableText {
  const cleanMessage = message.replace(REMOTE_METHOD_PREFIX, '');
  const prefixIndex = cleanMessage.indexOf(USER_FACING_PREFIX);
  if (prefixIndex === -1) return text(cleanMessage);
  return JSON.parse(cleanMessage.slice(prefixIndex + USER_FACING_PREFIX.length)) as TranslatableText;
}
