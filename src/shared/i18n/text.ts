import type en from './locales/en.json';

export type MessageKey = keyof typeof en;

export type TranslationParams = Record<string, string | number | Text>;

export interface TranslatableText {
  key: MessageKey;
  params: TranslationParams;
}

export interface RawText {
  raw: string;
}

export interface TextList {
  items: Array<Text | string>;
  separator: string;
}

export type Text = TranslatableText | RawText | TextList;

export function text(key: MessageKey, params: TranslationParams = {}): TranslatableText {
  return { key, params };
}

export function rawText(value: string): RawText {
  return { raw: value };
}

export function joinTexts(items: Array<Text | string>, separator: string): TextList {
  return { items, separator };
}

export function isText(value: unknown): value is Text {
  return typeof value === 'object' && value !== null && ('key' in value || 'raw' in value || 'items' in value);
}
