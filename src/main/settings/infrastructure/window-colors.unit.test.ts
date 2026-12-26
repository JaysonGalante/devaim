import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseStylesheetPalettes } from '#test-support/stylesheet-palettes.ts';
import { WINDOW_BACKGROUND_COLORS, WINDOW_BUTTON_SYMBOL_COLORS } from './window-colors.ts';

describe('WINDOW_BACKGROUND_COLORS', () => {
  it('match the page background of each palette, so the window opens in the colors of its page', () => {
    const palettes = parseStylesheetPalettes();

    const pageBackgrounds = { dark: palettes.dark['--bg'], light: palettes.light['--bg'] };

    assert.deepEqual(WINDOW_BACKGROUND_COLORS, pageBackgrounds);
  });
});

describe('WINDOW_BUTTON_SYMBOL_COLORS', () => {
  it('match the text of each palette, so the window buttons read like the header they are in', () => {
    const palettes = parseStylesheetPalettes();

    const textColors = { dark: palettes.dark['--text'], light: palettes.light['--text'] };

    assert.deepEqual(WINDOW_BUTTON_SYMBOL_COLORS, textColors);
  });
});
