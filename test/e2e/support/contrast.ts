import type { Locator } from 'playwright';

const OPAQUE_RGB = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/;

export async function readColors(element: Locator): Promise<{ label: string; background: string }> {
  return element.evaluate((node) => {
    const style = getComputedStyle(node);
    return { label: style.color, background: style.backgroundColor };
  });
}

export async function computeLabelContrast(element: Locator): Promise<number> {
  const { label, background } = await readColors(element);
  return computeContrast(label, background);
}

export function computeContrast(firstColor: string, secondColor: string): number {
  const firstLuminance = computeLuminance(firstColor);
  const secondLuminance = computeLuminance(secondColor);
  return (Math.max(firstLuminance, secondLuminance) + 0.05) / (Math.min(firstLuminance, secondLuminance) + 0.05);
}

function computeLuminance(color: string): number {
  const match = OPAQUE_RGB.exec(color);
  if (!match || (match[4] !== undefined && Number(match[4]) < 1)) throw new Error(`${color} is not an opaque rgb() color.`);
  const [red, green, blue] = match.slice(1, 4).map((channel) => {
    const value = Number(channel) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (red ?? 0) + 0.7152 * (green ?? 0) + 0.0722 * (blue ?? 0);
}
