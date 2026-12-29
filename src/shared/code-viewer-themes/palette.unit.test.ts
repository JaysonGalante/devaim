import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEVAIM_DARK, DEVAIM_LIGHT } from './devaim-themes.ts';
import { PALETTE_KEYS, changePaletteColor, changeThemeColor, isSamePalette, readPaletteColor } from './palette.ts';

const { palette } = DEVAIM_DARK;

describe('the colors of a theme', () => {
  it('are 26, each read and changed alone', () => {
    const changed = PALETTE_KEYS.map((key) => changePaletteColor(palette, key, '#123456'));

    const others = changed.map(
      (result, index) => PALETTE_KEYS.filter((key) => readPaletteColor(result, key) === '#123456').join() === PALETTE_KEYS[index],
    );

    assert.equal(new Set(PALETTE_KEYS).size, 26);
    assert.deepEqual(
      others,
      PALETTE_KEYS.map(() => true),
    );
    assert.equal(isSamePalette(palette, DEVAIM_DARK.palette), true);
  });

  it('make the theme dark or light with its background only', () => {
    const lit = changeThemeColor(DEVAIM_DARK, 'background', '#fdf6e3');

    assert.deepEqual(
      [lit, changeThemeColor(lit, 'background', '#000000'), changeThemeColor(DEVAIM_DARK, 'foreground', '#000000')].map(
        ({ appearance }) => appearance,
      ),
      ['light', 'dark', 'dark'],
    );
    assert.deepEqual(lit, {
      ...DEVAIM_DARK,
      appearance: 'light',
      palette: { ...palette, background: '#fdf6e3', gutterBackground: '#fdf6e3' },
    });
  });

  it('keep the background that the user gave to the line numbers', () => {
    const apart = changeThemeColor(DEVAIM_DARK, 'gutterBackground', '#111111');

    const { background, gutterBackground } = changeThemeColor(apart, 'background', '#000000').palette;

    assert.deepEqual([background, gutterBackground], ['#000000', '#111111']);
  });

  it('are the same however they are written, and not once one changes', () => {
    const black = changePaletteColor(palette, 'keyword', '#000000');

    assert.deepEqual(
      {
        written: isSamePalette(black, changePaletteColor(palette, 'keyword', 'rgb(0, 0, 0)')),
        surface: isSamePalette(palette, changePaletteColor(palette, 'addedSign', '#000000')),
        token: isSamePalette(palette, black),
        light: isSamePalette(palette, DEVAIM_LIGHT.palette),
      },
      { written: true, surface: false, token: false, light: false },
    );
  });
});
