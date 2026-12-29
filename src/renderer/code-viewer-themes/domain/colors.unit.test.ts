import { describe, expect, it } from 'vitest';
import { PALETTE_KEYS } from '#shared/code-viewer-themes/palette.ts';
import { MAIN_COLORS, MORE_COLORS, findColorLabel } from './colors.ts';

describe('the colors that the user can change', () => {
  it('are all those of a theme, once each: 12 on show, then 14 more, each with a label of its own', () => {
    const main = MAIN_COLORS.flatMap(({ keys }) => keys);

    expect([main.length, MORE_COLORS.length]).toEqual([12, 14]);
    expect([...main, ...MORE_COLORS].sort()).toEqual([...PALETTE_KEYS].sort());
    expect(new Set(PALETTE_KEYS.map(findColorLabel)).size).toBe(26);
  });
});
