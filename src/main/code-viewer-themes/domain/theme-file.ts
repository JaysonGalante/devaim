import {
  AUTO_CODE_VIEWER_THEME_ID,
  CODE_VIEWER_SURFACE_KEYS,
  CODE_VIEWER_TOKEN_KEYS,
  MAX_CODE_VIEWER_THEME_NAME_LENGTH,
  type CodeViewerPalette,
  type CodeViewerTheme,
} from '#shared/contract';
import { parseColor } from '#shared/color.ts';

const SCHEMA_VERSION = 1;
const ID = /^[a-z\d]+(?:-[a-z\d]+)*$/;
const MAX_ID_LENGTH = 80;
const FALLBACK_ID = 'theme';
// Some editors start a file with it.
const BYTE_ORDER_MARK = /^\uFEFF/;

// Reads the content of a theme file, which the user can write by hand. It throws at the first fault. The error says where it is, but
// not what is there: it goes to the log, which holds no text of the user.
export function parseThemeFile(content: string): CodeViewerTheme {
  const file = readObject(readJson(content.replace(BYTE_ORDER_MARK, '')), 'The file');
  if (file.schemaVersion !== SCHEMA_VERSION) throw new Error(`schemaVersion is not ${SCHEMA_VERSION}.`);
  return checkTheme(file);
}

export function buildThemeFile(theme: CodeViewerTheme): string {
  return `${JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...theme }, null, 2)}\n`;
}

// The theme alone, without what else the value holds. It throws at the first fault, and says where it is.
export function checkTheme(value: unknown): CodeViewerTheme {
  const { id, name, appearance, palette } = readObject(value, 'The theme');
  if (typeof id !== 'string' || !isThemeId(id)) throw new Error('id is not words in small letters joined with "-".');
  if (typeof name !== 'string' || name.trim() === '' || name.length > MAX_CODE_VIEWER_THEME_NAME_LENGTH) {
    throw new Error(`name is not a text of 1 to ${MAX_CODE_VIEWER_THEME_NAME_LENGTH} characters.`);
  }
  if (appearance !== 'dark' && appearance !== 'light') throw new Error('appearance is not "dark" or "light".');
  return { id, name: tidyThemeName(name), appearance, palette: checkPalette(palette) };
}

// Two spaces show as one: a name that differs only so would look the same in the list.
export function tidyThemeName(name: string): string {
  return name.trim().replaceAll(/\s+/g, ' ');
}

// The name in the letters that a file name and an id take. A number tells it from the ids taken.
export function buildThemeId(name: string, takenIds: ReadonlySet<string>): string {
  const slug = name
    .normalize('NFD')
    .replaceAll(/\p{Mn}/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z\d]+/g, '-')
    .replaceAll(/^-|-$/g, '');
  const base = slug || FALLBACK_ID;
  let id = base;
  for (let number = 2; takenIds.has(id) || id === AUTO_CODE_VIEWER_THEME_ID; number += 1) id = `${base}-${number}`;
  return id;
}

// The id is the name of the file too: it can hold no path.
export function isThemeId(id: string): boolean {
  return ID.test(id) && id.length <= MAX_ID_LENGTH && id !== AUTO_CODE_VIEWER_THEME_ID;
}

function checkPalette(value: unknown): CodeViewerPalette {
  const palette = readObject(value, 'palette');
  const tokens = readObject(palette.tokens, 'palette.tokens');
  return {
    ...checkColors(palette, CODE_VIEWER_SURFACE_KEYS, 'palette'),
    tokens: checkColors(tokens, CODE_VIEWER_TOKEN_KEYS, 'palette.tokens'),
  };
}

function checkColors<Key extends string>(values: Record<string, unknown>, keys: readonly Key[], place: string): Record<Key, string> {
  const colors = keys.map((key): [Key, string] => {
    const { [key]: color } = values;
    if (typeof color !== 'string' || !parseColor(color)) throw new Error(`${place}.${key} is not a color.`);
    return [key, color];
  });
  return Object.fromEntries(colors) as Record<Key, string>;
}

function readJson(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    throw new Error('The file is not JSON.');
  }
}

function readObject(value: unknown, place: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${place} is not a JSON object.`);
  return value as Record<string, unknown>;
}
