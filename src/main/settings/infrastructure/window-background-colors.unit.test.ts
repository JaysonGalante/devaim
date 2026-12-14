import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseStylesheetPalettes } from '#test-support/stylesheet-palettes.ts';
import { WINDOW_BACKGROUND_COLORS } from './window-background-colors.ts';

describe('WINDOW_BACKGROUND_COLORS', () => {
  it('match the page background of each palette, so the window opens in the colors of its page', () => {
    const palettes = parseStylesheetPalettes();

    const pageBackgrounds = { dark: palettes.dark['--bg'], light: palettes.light['--bg'] };

    assert.deepEqual(WINDOW_BACKGROUND_COLORS, pageBackgrounds);
  });
});
