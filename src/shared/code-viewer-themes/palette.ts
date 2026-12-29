import {
  CODE_VIEWER_SURFACE_KEYS,
  CODE_VIEWER_TOKEN_KEYS,
  type CodeViewerPalette,
  type CodeViewerTheme,
  type CodeViewerSurfaceKey,
  type CodeViewerTokenKey,
} from '#shared/contract';
import { type Color, computeContrast, formatHexColor, parseColor } from '#shared/color.ts';

export type PaletteKey = CodeViewerSurfaceKey | CodeViewerTokenKey;

export const PALETTE_KEYS: readonly PaletteKey[] = [...CODE_VIEWER_SURFACE_KEYS, ...CODE_VIEWER_TOKEN_KEYS];

const WHITE: Color = { red: 255, green: 255, blue: 255, alpha: 1 };
const BLACK: Color = { red: 0, green: 0, blue: 0, alpha: 1 };

export function readPaletteColor(palette: CodeViewerPalette, key: PaletteKey): string {
  return isTokenKey(key) ? palette.tokens[key] : palette[key];
}

export function changePaletteColor(palette: CodeViewerPalette, key: PaletteKey, color: string): CodeViewerPalette {
  return isTokenKey(key) ? { ...palette, tokens: { ...palette.tokens, [key]: color } } : { ...palette, [key]: color };
}

// Whether two palettes show the same: #fff is rgb(255, 255, 255).
export function isSamePalette(one: CodeViewerPalette, other: CodeViewerPalette): boolean {
  return PALETTE_KEYS.every((key) => normalizeColor(readPaletteColor(one, key)) === normalizeColor(readPaletteColor(other, key)));
}

// The theme with another color. Its background says whether it is dark or light, and that of the line numbers follows it while both are
// the same, as in every theme of devaim: a strip in the old color would stay beside the code.
export function changeThemeColor(theme: CodeViewerTheme, key: PaletteKey, color: string): CodeViewerTheme {
  const palette = changePaletteColor(theme.palette, key, color);
  if (key !== 'background') return { ...theme, palette };
  const { background, gutterBackground } = theme.palette;
  const isPlainGutter = normalizeColor(background) === normalizeColor(gutterBackground);
  return { ...theme, appearance: findAppearance(color), palette: isPlainGutter ? { ...palette, gutterBackground: color } : palette };
}

export function findAppearance(background: string): CodeViewerTheme['appearance'] {
  const color = parseColor(background) ?? BLACK;
  return computeContrast(color, WHITE) > computeContrast(color, BLACK) ? 'dark' : 'light';
}

function normalizeColor(value: string): string {
  const color = parseColor(value);
  return color ? formatHexColor(color) : value;
}

function isTokenKey(key: PaletteKey): key is CodeViewerTokenKey {
  return (CODE_VIEWER_TOKEN_KEYS as readonly string[]).includes(key);
}
