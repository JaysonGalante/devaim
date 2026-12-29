import { PALETTE_KEYS, type PaletteKey } from '#shared/code-viewer-themes/palette.ts';
import type { MessageKey } from '#shared/i18n/text.ts';

export interface ColorGroup {
  readonly title: MessageKey;
  readonly keys: readonly PaletteKey[];
}

// The colors that change a theme the most, always on show.
export const MAIN_COLORS: readonly ColorGroup[] = [
  { title: 'settings.codeThemes.surfaces', keys: ['background', 'foreground', 'addedBackground', 'removedBackground'] },
  {
    title: 'settings.codeThemes.tokens',
    keys: ['keyword', 'string', 'function', 'type', 'comment', 'number', 'property', 'operator'],
  },
];

const MAIN_KEYS = new Set(MAIN_COLORS.flatMap(({ keys }) => keys));
export const MORE_COLORS: readonly PaletteKey[] = PALETTE_KEYS.filter((key) => !MAIN_KEYS.has(key));

export function findColorLabel(key: PaletteKey): MessageKey {
  return `settings.codeThemes.color.${key}`;
}
