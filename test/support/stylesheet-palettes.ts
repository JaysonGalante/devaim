import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'sass-embedded';

export type PaletteName = 'dark' | 'light';
export type Palette = Record<string, string>;

const THEMES_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'renderer', 'shared', 'ui', 'themes.scss');
const DARK_BLOCK = /^:root \{([^}]*)\}/m;
const LIGHT_BLOCK = /@media \(prefers-color-scheme: light\) \{\s*:root \{([^}]*)\}/;

export function parseStylesheetPalettes(): Record<PaletteName, Palette> {
  const stylesheet = compile(THEMES_PATH, { style: 'expanded' }).css;
  const dark = parseTokens(stylesheet, DARK_BLOCK);
  return { dark, light: { ...dark, ...parseTokens(stylesheet, LIGHT_BLOCK) } };
}

function parseTokens(stylesheet: string, block: RegExp): Palette {
  const body = block.exec(stylesheet)?.[1];
  if (body === undefined) throw new Error(`The stylesheet has no block matching ${block}.`);
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name = '', value = '']) => [name, value.trim()]));
}
