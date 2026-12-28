import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type Color, computeContrast, formatHexColor, formatOpaqueColor, layColor, mixColors, parseColor } from './color.ts';

const WHITE: Color = { red: 255, green: 255, blue: 255, alpha: 1 };
const BLACK: Color = { red: 0, green: 0, blue: 0, alpha: 1 };

describe('formatHexColor', () => {
  itParam(
    'writes ${value.color} as ${value.hex}',
    [
      { color: '#FA0', hex: '#ffaa00' },
      { color: 'rgb(1, 20, 255)', hex: '#0114ff' },
      { color: 'rgba(158, 206, 106, 0.15)', hex: '#9ece6a26' },
      { color: 'rgba(0, 0, 0, 0)', hex: '#00000000' },
    ],
    ({ color, hex }) => {
      assert.equal(formatHexColor(parseColor(color) ?? WHITE), hex);
    },
  );
});

describe('parseColor', () => {
  itParam(
    'reads ${value.written}',
    [
      { written: '#7aA2f7', color: { red: 122, green: 162, blue: 247, alpha: 1 } },
      { written: '#fa0', color: { red: 255, green: 170, blue: 0, alpha: 1 } },
      { written: '#fa03', color: { red: 255, green: 170, blue: 0, alpha: 0.2 } },
      { written: '#ffaa0033', color: { red: 255, green: 170, blue: 0, alpha: 0.2 } },
      { written: 'rgb(1, 20, 255)', color: { red: 1, green: 20, blue: 255, alpha: 1 } },
      { written: 'rgba(122,162,247,0.08)', color: { red: 122, green: 162, blue: 247, alpha: 0.08 } },
      { written: 'rgba(0, 0, 0, .5)', color: { red: 0, green: 0, blue: 0, alpha: 0.5 } },
      { written: 'RGBA(0, 0, 0, 0)', color: { red: 0, green: 0, blue: 0, alpha: 0 } },
    ],
    ({ written, color }) => {
      assert.deepEqual(parseColor(written), color);
    },
  );

  itParam(
    'refuses "${value}"',
    [
      '',
      'red',
      '7aa2f7',
      '#7aa2f',
      '#7aa2fg',
      'rgb(256, 0, 0)',
      'rgba(0, 0, 0, 1.5)',
      'rgb(1, 2)',
      'var(--x)',
      '#fff; color: red',
      '#fff\n',
    ],
    (written) => {
      assert.equal(parseColor(written), null);
    },
  );
});

describe('the colors laid one over another', () => {
  it('show the one under by what the one over lets through', () => {
    const shown = [layColor({ ...WHITE, alpha: 0.2 }, BLACK), layColor(WHITE, BLACK), layColor({ ...WHITE, alpha: 0 }, BLACK)];

    assert.deepEqual(shown.map(formatOpaqueColor), ['rgb(51, 51, 51)', 'rgb(255, 255, 255)', 'rgb(0, 0, 0)']);
    assert.deepEqual(
      shown.map(({ alpha }) => alpha),
      [1, 1, 1],
    );
  });

  it('mix by a share, and show as whole channels', () => {
    assert.equal(formatOpaqueColor(mixColors(BLACK, { red: 255, green: 101, blue: 1, alpha: 1 }, 0.5)), 'rgb(128, 51, 1)');
  });
});

describe('computeContrast', () => {
  itParam(
    'gives the contrast of WCAG for ${value.one} and ${value.other}',
    [
      { one: '#000000', other: '#ffffff', contrast: '21.00' },
      { one: '#ffffff', other: '#767676', contrast: '4.54' },
      { one: '#777777', other: '#ffffff', contrast: '4.48' },
      { one: '#123456', other: '#123456', contrast: '1.00' },
      { one: '#333333', other: '#000000', contrast: '1.66' },
    ],
    ({ one, other, contrast }) => {
      assert.equal(computeContrast(parseColor(one) ?? WHITE, parseColor(other) ?? WHITE).toFixed(2), contrast);
    },
  );
});
