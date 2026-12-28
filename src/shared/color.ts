// A color of the screen. The red, the green and the blue go from 0 to 255, and the alpha from 0, clear, to 1.
export interface Color {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
  readonly alpha: number;
}

const HEX = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
const NUMBER = String.raw`\s*(\d{1,3}(?:\.\d+)?)\s*`;
const RGB = new RegExp(`^rgba?\\(${NUMBER},${NUMBER},${NUMBER}(?:,\\s*(\\d?\\.\\d+|\\d+(?:\\.\\d+)?)\\s*)?\\)$`, 'i');

// Reads a color written as #rgb, #rgba, #rrggbb, #rrggbbaa, rgb(r, g, b) or rgba(r, g, b, a). Null for anything else.
export function parseColor(value: string): Color | null {
  const channels = HEX.test(value)
    ? readHexChannels(value)
    : RGB.exec(value)
        ?.slice(1)
        .map((channel) => Number(channel ?? 1));
  if (!channels) return null;
  const [red = 0, green = 0, blue = 0, alpha = 1] = channels;
  return Math.max(red, green, blue) <= 255 && alpha <= 1 ? { red, green, blue, alpha } : null;
}

function readHexChannels(value: string): number[] {
  const digits = value.slice(1);
  const pairs = digits.length <= 4 ? [...digits].map((digit) => `${digit}${digit}`) : (digits.match(/../g) ?? []);
  return pairs.map((pair, index) => Number.parseInt(pair, 16) / (index === 3 ? 255 : 1));
}

// An opaque color, as CSS writes it. The channels are whole numbers, as on the screen.
export function formatOpaqueColor({ red, green, blue }: Color): string {
  return `rgb(${[red, green, blue].map(Math.round).join(', ')})`;
}

// A color as #rrggbb, or as #rrggbbaa when it is translucent.
export function formatHexColor({ red, green, blue, alpha }: Color): string {
  const channels = [red, green, blue, ...(alpha < 1 ? [alpha * 255] : [])];
  return `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
}

// The color that shows where one is over an opaque one.
export function layColor(over: Color, under: Color): Color {
  return mixColors(under, { ...over, alpha: 1 }, over.alpha);
}

// Goes from a color to another one, by a share from 0 to 1.
export function mixColors(from: Color, to: Color, share: number): Color {
  const mix = (channel: keyof Color) => from[channel] + (to[channel] - from[channel]) * share;
  return { red: mix('red'), green: mix('green'), blue: mix('blue'), alpha: mix('alpha') };
}

// The contrast of two opaque colors, from 1 to 21, as WCAG 2.2 defines it.
export function computeContrast(one: Color, other: Color): number {
  const [lighter = 0, darker = 0] = [one, other].map(computeLuminance).sort((first, second) => second - first);
  return (lighter + 0.05) / (darker + 0.05);
}

function computeLuminance({ red, green, blue }: Color): number {
  const [linearRed = 0, linearGreen = 0, linearBlue = 0] = [red, green, blue].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linearRed + 0.7152 * linearGreen + 0.0722 * linearBlue;
}
