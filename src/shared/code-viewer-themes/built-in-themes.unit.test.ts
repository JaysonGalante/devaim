import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { type Color, computeContrast, parseColor } from '#shared/color.ts';
import { CODE_VIEWER_TOKEN_KEYS, type CodeViewerTheme } from '#shared/contract';
import { itParam } from '#test-support/it-param.ts';
import { BUILT_IN_THEMES } from './built-in-themes.ts';

const WHITE: Color = { red: 255, green: 255, blue: 255, alpha: 1 };
const BLACK: Color = { red: 0, green: 0, blue: 0, alpha: 1 };
const TRANSLUCENT = ['lineHighlight', 'addedBackground', 'removedBackground', 'hunkBackground'];

const measureRedness = ({ red, green }: Color) => red - green;
const measureVividness = ({ red, green, blue }: Color) => Math.max(red, green, blue) - Math.min(red, green, blue);
const listColors = ({ palette: { tokens, ...surfaces } }: CodeViewerTheme) => Object.entries({ ...surfaces, ...tokens });

describe('the built-in themes', () => {
  it('are 32, dark ones then light ones, those of devaim first', () => {
    const [dark, light] = (['dark', 'light'] as const).map((name) => BUILT_IN_THEMES.filter(({ appearance }) => appearance === name));

    assert.deepEqual(
      { counts: [dark?.length, light?.length], first: [dark?.[0]?.name, light?.[0]?.name], isGrouped: BUILT_IN_THEMES },
      { counts: [22, 10], first: ['Devaim Dark', 'Devaim Light'], isGrouped: [...(dark ?? []), ...(light ?? [])] },
    );
  });

  it('each have an id and a name of their own', () => {
    const ids = BUILT_IN_THEMES.map(({ id }) => id);

    assert.deepEqual(
      ids.filter((id) => !/^[a-z\d]+(?:-[a-z\d]+)*$/.test(id)),
      [],
    );
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(BUILT_IN_THEMES.map(({ name }) => name)).size, ids.length);
  });

  itParam('have a color for each part, opaque but for the tints: ${value.name}', BUILT_IN_THEMES, (theme) => {
    const colors = listColors(theme);

    const faults = colors.filter(([name, value]) => {
      const color = parseColor(value);
      return !color || color.alpha === 0 || color.alpha < 1 !== TRANSLUCENT.includes(name);
    });

    assert.deepEqual({ count: colors.length, faults }, { count: 11 + CODE_VIEWER_TOKEN_KEYS.length, faults: [] });
  });

  itParam('say whether they are dark or light as their background is: ${value.name}', BUILT_IN_THEMES, ({ appearance, palette }) => {
    const background = parseColor(palette.background) ?? BLACK;

    const isDark = computeContrast(background, WHITE) > computeContrast(background, BLACK);

    assert.equal(appearance, isDark ? 'dark' : 'light');
  });

  itParam('add in a color less red than the one that they remove in: ${value.name}', BUILT_IN_THEMES, ({ palette }) => {
    const [added, removed] = [palette.addedSign, palette.removedSign].map((value) => measureRedness(parseColor(value) ?? BLACK));

    assert.ok((added ?? 0) < (removed ?? 0), `${palette.addedSign} is added, and ${palette.removedSign} removed`);
  });

  itParam('draw the comments in a duller color than the keywords: ${value.name}', BUILT_IN_THEMES, ({ palette: { tokens } }) => {
    const [comment, keyword] = [tokens.comment, tokens.keyword].map((value) => measureVividness(parseColor(value) ?? BLACK));

    assert.ok((comment ?? 0) < (keyword ?? 0), `${tokens.comment} is a comment, and ${tokens.keyword} a keyword`);
  });

  it('that others made are each in NOTICE.md, which the app ships', () => {
    const notice = fs
      .readFileSync('NOTICE.md', 'utf8')
      .replaceAll(
        'Catppuccin Mocha, Macchiato, Frappé, Latte',
        'Catppuccin Mocha, Catppuccin Macchiato, Catppuccin Frappé, Catppuccin Latte',
      );
    const credited = notice
      .split('\n')
      .filter((line) => line.startsWith('| '))
      .flatMap((line) => (line.split('|')[1] ?? '').split(',').map((name) => name.trim()));

    const { build } = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { build: { files: string[] } };
    const missing = BUILT_IN_THEMES.filter(({ id, name }) => !id.startsWith('devaim-') && !credited.includes(name));

    assert.deepEqual(
      { missing: missing.map(({ name }) => name), isShipped: build.files.includes('NOTICE.md') },
      { missing: [], isShipped: true },
    );
  });
});
