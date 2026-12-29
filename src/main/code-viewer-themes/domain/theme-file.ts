import {
  AUTO_CODE_VIEWER_THEME_ID,
  CODE_VIEWER_SURFACE_KEYS,
  CODE_VIEWER_TOKEN_KEYS,
  MAX_CODE_VIEWER_THEME_NAME_LENGTH,
  type CodeViewerPalette,
  type CodeViewerTheme,
} from '#shared/contract';
import { parseColor } from '#shared/color.ts';
import { findAppearance } from '#shared/code-viewer-themes/palette.ts';
import { UserFacingError } from '#shared/errors.ts';

export const THEME_FILE_EXTENSION = 'devaim-codeviewer-theme';

const SCHEMA_VERSION = 1;
const ID = /^[a-z\d]+(?:-[a-z\d]+)*$/;
const MAX_ID_LENGTH = 80;
const FALLBACK_ID = 'theme';
// The control characters, those that turn the text around, and the letters that draw nothing, such as U+200B and U+3164. Not those that
// change how the letters around them show: U+200C and U+200D, as in Persian and in the emoji of a family, and U+FE0F, as in a red heart.
const INVISIBLE = /(?![\u200C\u200D\uFE0F])[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]/gu;
const JOINER = /\u200C|\u200D|\uFE0F/g;
// With nothing before them, or no letter to join after them, they show nothing.
const LONE_JOINERS = /(?<=^| )(?:\u200C|\u200D|\uFE0F)+|(?:\u200C|\u200D)+(?= |$)/g;
// Some editors start a file with it.
const BYTE_ORDER_MARK = /^\uFEFF/;

// Reads the content of a theme file, which the user can write by hand. It throws at the first fault. The error says where it is, but
// not what is there: it goes to the log too, which holds no text of the user.
export function parseThemeFile(content: string): CodeViewerTheme {
  const file = readJson(content.replace(BYTE_ORDER_MARK, ''));
  if (!isObject(file)) throw new UserFacingError('errors.codeThemes.notATheme');
  const { schemaVersion } = file;
  if (typeof schemaVersion === 'number' && schemaVersion > SCHEMA_VERSION) throw new UserFacingError('errors.codeThemes.newerVersion');
  if (schemaVersion !== SCHEMA_VERSION) throw new UserFacingError('errors.codeThemes.notATheme');
  return checkTheme(file);
}

export function buildThemeFile(theme: CodeViewerTheme): string {
  return `${JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...theme }, null, 2)}\n`;
}

// The theme alone, without what else the value holds. It throws at the first fault, and says where it is. The background says whether
// the theme is dark or light, whatever the value says: the two could disagree.
export function checkTheme(value: unknown): CodeViewerTheme {
  const { id, name, appearance, palette } = isObject(value) ? value : {};
  if (typeof id !== 'string' || !isThemeId(id)) throw new UserFacingError('errors.codeThemes.wrongId', { count: MAX_ID_LENGTH });
  const tidyName = typeof name === 'string' ? tidyThemeName(name) : '';
  if (tidyName === '' || tidyName.length > MAX_CODE_VIEWER_THEME_NAME_LENGTH) {
    throw new UserFacingError('errors.codeThemes.wrongName', { count: MAX_CODE_VIEWER_THEME_NAME_LENGTH });
  }
  if (appearance !== 'dark' && appearance !== 'light') throw new UserFacingError('errors.codeThemes.wrongAppearance');
  const colors = checkPalette(palette);
  return { id, name: tidyName, appearance: findAppearance(colors.background), palette: colors };
}

// Without what does not show: a name of it alone would be an empty line in the list, and one that differs by it only would look the
// same as another. Two spaces show as one.
export function tidyThemeName(name: string): string {
  const visible = name.replaceAll(/\s+/g, ' ').replaceAll(INVISIBLE, '').replaceAll(LONE_JOINERS, '');
  return visible.replaceAll(/ +/g, ' ').trim();
}

// The name, with a number when another theme has it: "Nord 2", then "Nord 3". A number that is part of the name stays, as in "Base 16",
// and so does a year.
export function buildFreeName(name: string, takenNames: readonly string[]): string {
  const isTaken = (candidate: string) => takenNames.some((taken) => isSameName(taken, candidate));
  const source = name.replace(/ \d{1,2}$/, '');
  const base = isTaken(source) ? source : name;
  let free = name;
  for (let number = 2; isTaken(free); number += 1) {
    const end = ` ${number}`;
    // Not in the middle of an emoji, which would leave half of it.
    const start = base.slice(0, MAX_CODE_VIEWER_THEME_NAME_LENGTH - end.length).replace(/[\uD800-\uDBFF]$/, '');
    free = `${start.trimEnd()}${end}`;
  }
  return free;
}

// Whether two names look the same in the list, or nearly.
export function isSameName(one: string, other: string): boolean {
  const [first, second] = [one, other].map((name) => name.replaceAll(JOINER, '').toLowerCase());
  return first === second;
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
  if (!isObject(value)) throw buildFault('palette');
  const { tokens } = value;
  if (!isObject(tokens)) throw buildFault('palette.tokens');
  return {
    ...checkColors(value, CODE_VIEWER_SURFACE_KEYS, 'palette'),
    tokens: checkColors(tokens, CODE_VIEWER_TOKEN_KEYS, 'palette.tokens'),
  };
}

function checkColors<Key extends string>(values: Record<string, unknown>, keys: readonly Key[], place: string): Record<Key, string> {
  const colors = keys.map((key): [Key, string] => {
    const { [key]: color } = values;
    if (typeof color !== 'string' || !parseColor(color))
      throw new UserFacingError('errors.codeThemes.notAColor', { place: `${place}.${key}` });
    return [key, color];
  });
  return Object.fromEntries(colors) as Record<Key, string>;
}

function readJson(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    return null;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function buildFault(place: string): UserFacingError {
  return new UserFacingError('errors.codeThemes.wrongPart', { place });
}
