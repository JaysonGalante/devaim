import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseColor } from '#shared/color.ts';
import type { CodeViewerPalette } from '#shared/contract';
import { itParam } from '#test-support/it-param.ts';
import { parseStylesheetPalettes } from '#test-support/stylesheet-palettes.ts';
import { DEVAIM_DARK, DEVAIM_LIGHT } from './devaim-themes.ts';

const TINT_ALPHA = 0.14;

describe('the themes of devaim', () => {
  itParam(
    'have the backgrounds and the text of the ${value.name} theme of the window',
    [
      { name: 'dark' as const, palette: DEVAIM_DARK.palette },
      { name: 'light' as const, palette: DEVAIM_LIGHT.palette },
    ],
    ({ name, palette }) => {
      const window = parseStylesheetPalettes()[name];
      const readSurfaces = (one: Omit<CodeViewerPalette, 'tokens' | 'lineHighlight' | 'addedSign' | 'removedSign' | 'hunkBackground'>) =>
        [
          ...[one.background, one.foreground, one.gutterBackground, one.gutterForeground, one.addedBackground, one.removedBackground],
          one.hunkForeground,
        ].map(parseColor);
      const tint = (value = '') => {
        const { red, green, blue } = parseColor(value) ?? {};
        return `rgba(${red}, ${green}, ${blue}, ${TINT_ALPHA})`;
      };

      const surfaces = readSurfaces(palette);

      assert.deepEqual(
        surfaces,
        readSurfaces({
          background: window['--bg-input'] ?? '',
          foreground: window['--text'] ?? '',
          gutterBackground: window['--bg-input'] ?? '',
          gutterForeground: window['--text-muted'] ?? '',
          addedBackground: tint(window['--success']),
          removedBackground: tint(window['--danger']),
          hunkForeground: window['--text-muted'] ?? '',
        }),
      );
      assert.ok(!surfaces.includes(null));
    },
  );
});
