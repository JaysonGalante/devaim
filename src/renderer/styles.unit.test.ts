import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { computeContrast } from '#e2e-support/contrast.ts';
import { itParam } from '#test-support/it-param.ts';
import { type Palette, type PaletteName, parseStylesheetPalettes } from '#test-support/stylesheet-palettes.ts';

type Rgba = [number, number, number, number];

interface Color {
  label: string;
  resolve(palette: Palette): Rgba;
}

const TEXT_CONTRAST = 4.5;
const NON_TEXT_CONTRAST = 3;
const TRANSPARENT: Color = { label: 'transparent', resolve: () => [0, 0, 0, 0] };
const SURFACES = tokens('--bg', '--bg-sidebar', '--bg-elevated', '--bg-hover', '--bg-input', '--bg-sunken');
const SELECTED_ROWS = tokens('--bg', '--bg-sidebar', '--bg-elevated').map((surface) => over(token('--accent-soft'), surface));
const PILL_SURFACES = [token('--bg'), token('--bg-elevated'), over(token('--accent-soft'), token('--bg-elevated'))];
const TONES = ['--success', '--warning', '--danger', '--accent-hover', '--type-bug', '--type-dri', '--type-feature', '--type-free'];
const TYPE_COLORS = ['--type-bug', '--type-dri', '--type-feature', '--type-free'];
const TERMINAL_COLORS = ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan'].flatMap((color) => [
  `--terminal-${color}`,
  `--terminal-bright-${color}`,
]);

const CONTRAST_RULES: Array<{ foregrounds: Color[]; backgrounds: Color[]; minimum: number; palettes?: PaletteName[] }> = [
  { foregrounds: tokens('--text', '--text-muted', '--accent-hover'), backgrounds: [...SURFACES, ...SELECTED_ROWS], minimum: TEXT_CONTRAST },
  {
    foregrounds: tokens('--danger', '--success', '--warning'),
    backgrounds: [...tokens('--bg', '--bg-elevated', '--bg-hover', '--bg-input'), over(token('--accent-soft'), token('--bg'))],
    minimum: TEXT_CONTRAST,
  },
  { foregrounds: tokens('--type-feature'), backgrounds: tokens('--bg-input'), minimum: TEXT_CONTRAST },
  { foregrounds: tokens('--text'), backgrounds: tokens('--bg-code', '--bg-code-inline'), minimum: TEXT_CONTRAST },
  ...TONES.map((tone) => ({
    foregrounds: [mix(token(tone), 60, token('--text-strong'))],
    backgrounds: PILL_SURFACES.map((surface) => over(tint(tone, 18), surface)),
    minimum: TEXT_CONTRAST,
  })),
  {
    foregrounds: [mix(token('--danger'), 60, token('--text-strong'))],
    backgrounds: tokens('--bg', '--bg-elevated').map((surface) => over(tint('--danger', 12), surface)),
    minimum: TEXT_CONTRAST,
  },
  {
    foregrounds: tokens('--text'),
    backgrounds: [
      over(tint('--danger', 14), token('--bg')),
      ...tokens('--bg', '--bg-elevated').map((surface) => over(tint('--warning', 10), surface)),
    ],
    minimum: TEXT_CONTRAST,
  },
  {
    foregrounds: tokens('--text', '--text-muted'),
    backgrounds: TYPE_COLORS.map((type) => mix(token(type), 12, token('--bg'))),
    minimum: TEXT_CONTRAST,
  },
  { foregrounds: tokens('--bg'), backgrounds: tokens('--danger'), minimum: TEXT_CONTRAST },
  { foregrounds: tokens('--on-accent'), backgrounds: tokens('--accent-strong', '--accent-strong-hover'), minimum: TEXT_CONTRAST },
  { foregrounds: tokens(...TERMINAL_COLORS), backgrounds: tokens('--bg'), minimum: TEXT_CONTRAST },
  { foregrounds: tokens('--text'), backgrounds: [over(token('--terminal-selection'), token('--bg'))], minimum: TEXT_CONTRAST },
  { foregrounds: tokens('--bg'), backgrounds: tokens('--text'), minimum: TEXT_CONTRAST },
  {
    foregrounds: tokens('--terminal-white', '--terminal-bright-white'),
    backgrounds: tokens('--bg'),
    minimum: TEXT_CONTRAST,
    palettes: ['dark'],
  },
  { foregrounds: tokens('--terminal-black', '--terminal-white'), backgrounds: tokens('--bg'), minimum: TEXT_CONTRAST, palettes: ['light'] },
  { foregrounds: tokens('--accent'), backgrounds: SURFACES, minimum: NON_TEXT_CONTRAST },
  { foregrounds: tokens('--border-input'), backgrounds: tokens('--bg', '--bg-elevated'), minimum: NON_TEXT_CONTRAST },
  { foregrounds: tokens(...TYPE_COLORS), backgrounds: tokens('--bg', '--bg-sidebar', '--bg-elevated'), minimum: NON_TEXT_CONTRAST },
  { foregrounds: tokens('--switch-knob'), backgrounds: tokens('--switch-track', '--accent'), minimum: NON_TEXT_CONTRAST },
];

const PALETTES = parseStylesheetPalettes();

describe('the colors of the stylesheet', () => {
  itParam(
    '${value.palette}: ${value.foreground.label} on ${value.background.label} reaches ${value.minimum}:1',
    (Object.entries(PALETTES) as Array<[PaletteName, Palette]>).flatMap(([palette, tokenValues]) =>
      CONTRAST_RULES.filter((rule) => rule.palettes?.includes(palette) ?? true).flatMap(({ foregrounds, backgrounds, minimum }) =>
        foregrounds.flatMap((foreground) => backgrounds.map((background) => ({ palette, tokenValues, foreground, background, minimum }))),
      ),
    ),
    ({ tokenValues, foreground, background, minimum }) => {
      const contrast = computeContrast(formatOpaque(foreground.resolve(tokenValues)), formatOpaque(background.resolve(tokenValues)));

      assert.ok(contrast >= minimum, `${contrast.toFixed(2)}:1`);
    },
  );
});

function tokens(...names: string[]): Color[] {
  return names.map(token);
}

function token(name: string): Color {
  return {
    label: name,
    resolve(palette) {
      const value = palette[name];
      if (value === undefined) throw new Error(`The stylesheet has no ${name} token.`);
      return parseColor(value);
    },
  };
}

function tint(name: string, percent: number): Color {
  return { ...mix(token(name), percent, TRANSPARENT), label: `${name} ${percent}%` };
}

function mix(first: Color, percent: number, second: Color): Color {
  return {
    label: `mix(${first.label} ${percent}%, ${second.label})`,
    resolve(palette) {
      const share = percent / 100;
      const [firstColor, secondColor] = [first.resolve(palette), second.resolve(palette)];
      const alpha = firstColor[3] * share + secondColor[3] * (1 - share);
      const mixChannel = (index: number) =>
        alpha === 0 ? 0 : (firstColor[index]! * firstColor[3] * share + secondColor[index]! * secondColor[3] * (1 - share)) / alpha;
      return [mixChannel(0), mixChannel(1), mixChannel(2), alpha];
    },
  };
}

function over(layer: Color, base: Color): Color {
  return {
    label: `${layer.label} over ${base.label}`,
    resolve(palette) {
      const [layerColor, baseColor] = [layer.resolve(palette), base.resolve(palette)];
      const blendChannel = (index: number) => layerColor[index]! * layerColor[3] + baseColor[index]! * (1 - layerColor[3]);
      return [blendChannel(0), blendChannel(1), blendChannel(2), baseColor[3]];
    },
  };
}

function parseColor(value: string): Rgba {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value)?.[1];
  if (hex) {
    const digits = hex.length === 3 ? [...hex].map((digit) => digit + digit) : (hex.match(/../g) ?? []);
    const [red = 0, green = 0, blue = 0] = digits.map((pair) => parseInt(pair, 16));
    return [red, green, blue, 1];
  }
  const rgba = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value);
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), rgba[4] === undefined ? 1 : Number(rgba[4])];
  throw new Error(`${value} is not a color the test can read.`);
}

function formatOpaque(color: Rgba): string {
  if (Math.abs(color[3] - 1) > 1e-9) throw new Error(`rgba(${color.join(', ')}) is not opaque.`);
  return `rgb(${color
    .slice(0, 3)
    .map((channel) => Math.round(channel))
    .join(', ')})`;
}
