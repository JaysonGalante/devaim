import { describe, expect, it } from 'vitest';
import { computeContrast as measureContrast } from '#e2e-support/contrast.ts';
import { DEVAIM_DARK, DEVAIM_LIGHT } from '#shared/code-viewer-themes/devaim-palettes.ts';
import { type Color, formatOpaqueColor, layColor, parseColor } from '#shared/color.ts';
import { CODE_VIEWER_TOKEN_KEYS, type CodeViewerPalette, type CodeViewerTokenKey } from '#shared/contract';
import { type CodeColors, buildCodeColors, raiseContrast } from './code-colors.ts';

const MINIMUM = 4.5;
// Too faint everywhere, on backgrounds that go apart: a dark one, with lines tinted in white and in black.
const FAINT = generatePalette('#3a3d4a', {
  background: '#282a36',
  gutterBackground: '#0c0d12',
  lineHighlight: 'rgba(255, 255, 255, 0.1)',
  addedBackground: 'rgba(255, 255, 255, 0.2)',
  removedBackground: 'rgba(0, 0, 0, 0.5)',
  hunkBackground: 'rgba(255, 255, 255, 0.25)',
});
const FAINT_LIGHT = generatePalette('#ffffffcc', {
  background: '#fdf6e3',
  gutterBackground: 'rgba(0, 0, 0, 0.1)',
  lineHighlight: 'rgba(0, 0, 0, 0.1)',
  addedBackground: 'rgba(0, 128, 0, 0.2)',
  removedBackground: 'rgba(255, 0, 0, 0.2)',
  hunkBackground: '#b8b8b8',
});
// The numbers of the lines are the hardest to read where nothing changed: the tints darken a gutter that stands out.
const FAINT_GUTTER = generatePalette('#66666f', {
  background: '#101014',
  gutterBackground: '#50505a',
  lineHighlight: 'rgba(0, 0, 0, 0.1)',
  addedBackground: 'rgba(0, 0, 0, 0.3)',
  removedBackground: 'rgba(0, 0, 0, 0.4)',
  hunkBackground: 'rgba(0, 0, 0, 0.5)',
});

type Backgrounds = Pick<
  CodeViewerPalette,
  'background' | 'gutterBackground' | 'lineHighlight' | 'addedBackground' | 'removedBackground' | 'hunkBackground'
>;

// A palette whose texts all have the same color.
function generatePalette(text: string, backgrounds: Backgrounds): CodeViewerPalette {
  return {
    ...backgrounds,
    ...{ foreground: text, gutterForeground: text, addedSign: text, removedSign: text, hunkForeground: text },
    tokens: Object.fromEntries(CODE_VIEWER_TOKEN_KEYS.map((key) => [key, text])) as Record<CodeViewerTokenKey, string>,
  };
}

const read = (value: string): Color => {
  const color = parseColor(value);
  if (!color) throw new Error(`${value} is no color.`);
  return color;
};

// Each text on each background that it can be on, with the tint of the line under the pointer or without it.
function listPairs(palette: CodeViewerPalette, colors: CodeColors): Array<{ pair: string; contrast: number }> {
  const { lineHighlight, addedBackground: added, removedBackground: removed, hunkBackground: hunk } = palette;
  const lay = (...layers: string[]) =>
    formatOpaqueColor(layers.reduce<Color>((under, layer) => layColor(read(layer), under), read(palette.background)));
  const ofCode = { plain: [], added: [added], removed: [removed] };
  const gutter = palette.gutterBackground;
  const places: Array<[string[], Record<string, string[]>]> = [
    [['--code-text', ...CODE_VIEWER_TOKEN_KEYS.map((key) => `--code-${key}`)], ofCode],
    [['--code-gutter-text'], { ...ofCode, gutter: [gutter], 'gutter added': [gutter, added], 'gutter removed': [gutter, removed] }],
    [['--code-gutter-text'], { 'gutter hunk': [gutter, hunk] }],
    [['--code-added-sign'], { added: [added] }],
    [['--code-removed-sign'], { removed: [removed] }],
    [['--code-hunk-text'], { hunk: [hunk] }],
  ];
  return places.flatMap(([texts, backgrounds]) =>
    texts.flatMap((text) =>
      Object.entries(backgrounds).flatMap(([name, layers]) =>
        [layers, [...layers, lineHighlight]].map((shown) => ({
          pair: `${text} on ${name}${shown === layers ? '' : ' under the pointer'}`,
          contrast: measureContrast(colors[text as keyof CodeColors] ?? '', lay(...shown)),
        })),
      ),
    ),
  );
}

describe('the colors of the code', () => {
  it.each([
    { name: 'Devaim Dark', palette: DEVAIM_DARK },
    { name: 'Devaim Light', palette: DEVAIM_LIGHT },
    { name: 'a faint dark palette', palette: FAINT },
    { name: 'a faint light palette', palette: FAINT_LIGHT },
    { name: 'a gutter that stands out', palette: FAINT_GUTTER },
  ])('read well on each of their backgrounds, with $name', ({ palette }) => {
    const pairs = listPairs(palette, buildCodeColors(palette));

    expect({ count: pairs.length, faint: pairs.filter(({ contrast }) => contrast < MINIMUM) }).toEqual({ count: 116, faint: [] });
  });

  it.each([
    { name: 'Devaim Dark', palette: DEVAIM_DARK },
    { name: 'Devaim Light', palette: DEVAIM_LIGHT },
  ])('are those that $name chose, which read well as they are', ({ palette }) => {
    const colors = buildCodeColors(palette);

    const opaque = (value: string) => formatOpaqueColor(read(value));
    expect(colors).toEqual({
      '--code-background': opaque(palette.background),
      '--code-gutter': opaque(palette.gutterBackground),
      '--code-line': palette.lineHighlight,
      '--code-added': palette.addedBackground,
      '--code-removed': palette.removedBackground,
      '--code-hunk': palette.hunkBackground,
      '--code-text': opaque(palette.foreground),
      '--code-gutter-text': opaque(palette.gutterForeground),
      '--code-added-sign': opaque(palette.addedSign),
      '--code-removed-sign': opaque(palette.removedSign),
      '--code-hunk-text': opaque(palette.hunkForeground),
      ...Object.fromEntries(CODE_VIEWER_TOKEN_KEYS.map((key) => [`--code-${key}`, opaque(palette.tokens[key])])),
    });
  });

  it('refuse a palette with something else than a color, and say what it is', () => {
    expect(() => buildCodeColors({ ...DEVAIM_DARK, lineHighlight: 'none' })).toThrow('none is not a color of a theme.');
  });
});

describe('raiseContrast', () => {
  it('changes a color no more than it needs', () => {
    const background = read('#ffffff');

    const raised = raiseContrast(read('#777777'), [background]);

    expect(formatOpaqueColor(raised)).toBe('rgb(118, 118, 118)');
  });

  it('starts from a translucent color as it shows', () => {
    const raised = raiseContrast(read('#00000080'), [read('#ffffff')]);

    expect(formatOpaqueColor(raised)).toBe('rgb(118, 118, 118)');
  });

  it('keeps the hue of a color', () => {
    const { red, green, blue } = raiseContrast(read('#6272a4'), [read('#282a36')]);

    expect(blue > green && green > red).toBe(true);
  });

  it('gives white or black, the one that reads best, when no color reads well on every background', () => {
    const backgrounds = [read('#000000'), read('#ffffff'), read('#eeeeee')];

    expect(formatOpaqueColor(raiseContrast(read('#777777'), backgrounds))).toMatch(/^rgb\((?:0, 0, 0|255, 255, 255)\)$/);
  });
});
