import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';

const ROOT_DIRECTORY = path.join(import.meta.dirname, '..');
const FLAT_LOGO = 'src/renderer/assets/logo.svg';
const FLAT_SHAPES = ['svg', 'rect', 'circle', 'path'];
// The usual sizes of the icon theme of Linux, hicolor.
const LINUX_SIZES = [16, 24, 32, 48, 64, 128, 256, 512];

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

describe('the icons of the packages', () => {
  it('have each usual size on Linux, and the size that their name says', () => {
    const folder = readIconPath('linux');

    const sizes = Object.fromEntries(listPngFiles(folder).map((file) => [file, readPngSize(path.join(folder, file))]));

    assert.deepEqual(sizes, Object.fromEntries(LINUX_SIZES.map((size) => [`${String(size)}x${String(size)}.png`, [size, size]])));
  });

  it('are one file of 1024 px on macOS, whose other sizes are made from it', () => {
    const file = readIconPath('mac');

    const size = readPngSize(file);

    assert.deepEqual(size, [1024, 1024]);
  });
});

// Where electron-builder takes the icons of a system from.
function readIconPath(system: 'linux' | 'mac'): string {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIRECTORY, 'package.json'), 'utf8')) as {
    build: Record<typeof system, { icon: string }>;
  };
  return path.join(ROOT_DIRECTORY, manifest.build[system].icon);
}

function listPngFiles(folder: string): string[] {
  return fs.readdirSync(folder).filter((file) => file.toLowerCase().endsWith('.png'));
}

// The width and the height of a PNG file, which it holds at the bytes 16 and 20.
function readPngSize(file: string): [width: number, height: number] {
  const png = fs.readFileSync(file);
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

// What a drawing has beyond plain shapes and colors.
function listEffects(svg: string): string[] {
  const elements = [...svg.matchAll(/<([a-z]\w*)/gi)].map(([, name = '']) => name).filter((name) => !FLAT_SHAPES.includes(name));
  const attributes = [...svg.matchAll(/\s([\w:-]+)=(["'])([\s\S]*?)\2/g)]
    .filter(([, name = '', , value = '']) => ['id', 'style', 'filter'].includes(name) || value.includes('url('))
    .map(([attribute]) => attribute.trim());
  return [...elements.map((name) => `<${name}>`), ...attributes];
}
