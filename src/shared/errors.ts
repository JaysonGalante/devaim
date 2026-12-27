import { type MessageKey, type TranslatableText, type TranslationParams, text } from './i18n/text.ts';

const USER_FACING_PREFIX = '__devaim_text__';
const REMOTE_METHOD_PREFIX = /^Error invoking remote method '[^']+': (?:Error: )?/;

export class UserFacingError extends Error {
  readonly text: TranslatableText;

  constructor(key: MessageKey, params: TranslationParams = {}) {
    super(key);
    this.name = 'UserFacingError';
    this.text = { key, params };
  }
}

// The error of the default case that ends a switch over every value of a union. TypeScript refuses it while a value
// has no case, as that value then reaches the default and is not never; at run time, it says which value got through,
// such as a status that another version of devaim wrote.
export class UnreachableCaseError extends Error {
  constructor(value: never) {
    super(`No case handles ${JSON.stringify(value)}.`);
    this.name = 'UnreachableCaseError';
  }
}

export function describeError(error: unknown): TranslatableText {
  return decodeErrorMessage(encodeErrorMessage(error));
}

export function encodeErrorMessage(error: unknown): string {
  if (error instanceof UserFacingError) return `${USER_FACING_PREFIX}${JSON.stringify(error.text)}`;
  return error instanceof Error ? error.message || error.name : String(error);
}

export function decodeErrorMessage(message: string): TranslatableText {
  const cleanMessage = message.replace(REMOTE_METHOD_PREFIX, '');
  const prefixIndex = cleanMessage.indexOf(USER_FACING_PREFIX);
  if (prefixIndex === -1) return text('errors.unexpected', { message: cleanMessage });
  return JSON.parse(cleanMessage.slice(prefixIndex + USER_FACING_PREFIX.length)) as TranslatableText;
}
