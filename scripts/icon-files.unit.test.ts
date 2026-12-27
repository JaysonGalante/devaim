import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';

const ROOT_DIRECTORY = path.join(import.meta.dirname, '..');
const FLAT_LOGO = 'src/renderer/assets/logo.svg';
const FLAT_SHAPES = ['svg', 'rect', 'circle', 'path'];

describe('the flat logo', () => {
  it('has plain shapes and colors only, so it stays sharp at 16 px and can be drawn several times in a page', () => {
    const svg = fs.readFileSync(path.join(ROOT_DIRECTORY, FLAT_LOGO), 'utf8');

    const effects = listEffects(svg);

    assert.deepEqual(effects, []);
  });

  it('fills its whole square: the margin of the detailed drawing would make it too small', () => {
    const svg = fs.readFileSync(path.join(ROOT_DIRECTORY, FLAT_LOGO), 'utf8');

    const [, square] = /<svg [^>]*viewBox="([^"]*)"/.exec(svg) ?? [];
    const [, width, height] = /<rect width="(\d+)" height="(\d+)"/.exec(svg) ?? [];

    assert.deepEqual({ square, width, height }, { square: '0 0 512 512', width: '512', height: '512' });
  });

  itParam(
    'is not flat with ${value.effects}',
    [
      { svg: '<svg><linearGradient/><rect fill="url(#tile)"/></svg>', effects: ['<linearGradient>', 'fill="url(#tile)"'] },
      { svg: "<svg><circle filter='url(#shadow)'/></svg>", effects: ["filter='url(#shadow)'"] },
      { svg: '<svg><circle id="dot" style="opacity: 0.5"/></svg>', effects: ['id="dot"', 'style="opacity: 0.5"'] },
    ],
    ({ svg, effects }) => {
      const found = listEffects(svg);

      assert.deepEqual(found, effects);
    },
  );
});

// What a drawing has beyond plain shapes and colors.
function listEffects(svg: string): string[] {
  const elements = [...svg.matchAll(/<([a-z]\w*)/gi)].map(([, name = '']) => name).filter((name) => !FLAT_SHAPES.includes(name));
  const attributes = [...svg.matchAll(/\s([\w:-]+)=(["'])([\s\S]*?)\2/g)]
    .filter(([, name = '', , value = '']) => ['id', 'style', 'filter'].includes(name) || value.includes('url('))
    .map(([attribute]) => attribute.trim());
  return [...elements.map((name) => `<${name}>`), ...attributes];
}
