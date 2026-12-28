import type { CodeViewerPalette } from '#shared/contract';
import { type Color, computeContrast, formatOpaqueColor, layColor, mixColors, parseColor } from '#shared/color.ts';

// The CSS custom properties that the code is drawn with, such as --code-background and --code-keyword.
export type CodeColors = Readonly<Record<`--code-${string}`, string>>;

// WCAG 2.2 AA asks for 4.5, and many themes that people love are under it. The screen rounds each tint that it lays over another
// color, which can take a little away.
const MINIMUM_TEXT_CONTRAST = 4.55;
const WHITE: Color = { red: 255, green: 255, blue: 255, alpha: 1 };
const BLACK: Color = { red: 0, green: 0, blue: 0, alpha: 1 };
const STEPS = 100;

// The backgrounds are those of the palette. A text that would be hard to read on one of its own gets lighter or darker, as the
// terminal does (terminal-screen.ts): the palette keeps the color that its author chose.
export function buildCodeColors(palette: CodeViewerPalette): CodeColors {
  const background = { ...readColor(palette.background), alpha: 1 };
  const gutter = layColor(readColor(palette.gutterBackground), background);
  const line = readColor(palette.lineHighlight);
  const added = readColor(palette.addedBackground);
  const removed = readColor(palette.removedBackground);
  const hunk = readColor(palette.hunkBackground);
  // Each background of a text also shows with the tint of the line under the pointer.
  const listBackgrounds = (under: Color, tints: Color[]) =>
    tints.map((tint) => layColor(tint, under)).flatMap((shown) => [shown, layColor(line, shown)]);
  const writeText = (color: string, backgrounds: Color[]) => formatOpaqueColor(raiseContrast(readColor(color), backgrounds));

  const ofCode = listBackgrounds(background, [background, added, removed]);
  const ofGutter = [...ofCode, ...listBackgrounds(gutter, [gutter, added, removed, hunk])];
  return {
    '--code-background': formatOpaqueColor(background),
    '--code-gutter': formatOpaqueColor(gutter),
    '--code-line': palette.lineHighlight,
    '--code-added': palette.addedBackground,
    '--code-removed': palette.removedBackground,
    '--code-hunk': palette.hunkBackground,
    '--code-text': writeText(palette.foreground, ofCode),
    '--code-gutter-text': writeText(palette.gutterForeground, ofGutter),
    '--code-added-sign': writeText(palette.addedSign, listBackgrounds(background, [added])),
    '--code-removed-sign': writeText(palette.removedSign, listBackgrounds(background, [removed])),
    '--code-hunk-text': writeText(palette.hunkForeground, listBackgrounds(background, [hunk])),
    ...Object.fromEntries(Object.entries(palette.tokens).map(([key, color]) => [`--code-${key}`, writeText(color, ofCode)])),
  };
}

// The nearest color, on the way to white or to black, that reads well on every background.
export function raiseContrast(color: Color, backgrounds: readonly Color[]): Color {
  const [background = BLACK] = backgrounds;
  const start = layColor(color, background);
  const measure = (candidate: Color) => Math.min(...backgrounds.map((under) => computeContrast(candidate, under)));
  const end = measure(WHITE) >= measure(BLACK) ? WHITE : BLACK;
  for (let step = 0; step < STEPS; step += 1) {
    const candidate = roundChannels(mixColors(start, end, step / STEPS));
    if (measure(candidate) >= MINIMUM_TEXT_CONTRAST) return candidate;
  }
  return end;
}

// As the screen shows it: a rounded channel can be the one that misses the contrast.
function roundChannels({ red, green, blue, alpha }: Color): Color {
  return { red: Math.round(red), green: Math.round(green), blue: Math.round(blue), alpha };
}

function readColor(value: string): Color {
  const color = parseColor(value);
  if (!color) throw new Error(`${value} is not a color of a theme.`);
  return color;
}
