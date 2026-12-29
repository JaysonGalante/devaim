import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BUILT_IN_THEMES } from '#shared/code-viewer-themes/built-in-themes.ts';
import { UserFacingError } from '#shared/errors.ts';
import { type TranslatableText, text } from '#shared/i18n/text.ts';
import { generateCodeViewerTheme } from '#test-support/generators/code-viewer-theme.ts';
import { itParam } from '#test-support/it-param.ts';
import { buildFreeName, buildThemeFile, buildThemeId, checkTheme, isThemeId, parseThemeFile } from './theme-file.ts';

const theme = generateCodeViewerTheme({ id: 'my-midnight', name: 'My Midnight' });
const { palette } = theme;
const { keyword: _keyword, ...otherTokens } = palette.tokens;

function readFault(run: () => unknown): TranslatableText {
  try {
    run();
  } catch (error) {
    if (error instanceof UserFacingError) return error.text;
    throw error;
  }
  return assert.fail('Nothing was refused.');
}

describe('a theme file', () => {
  it('holds a theme, and its version', () => {
    const file = buildThemeFile(theme);

    assert.equal((JSON.parse(file) as { schemaVersion: number }).schemaVersion, 1);
    assert.deepEqual(parseThemeFile(file), theme);
  });

  it('can hold each theme of devaim', () => {
    assert.deepEqual(
      BUILT_IN_THEMES.map((builtIn) => parseThemeFile(buildThemeFile(builtIn))),
      BUILT_IN_THEMES,
    );
  });

  it('can start with the mark of some editors, and tidies the spaces of the name', () => {
    const file = `\uFEFF${buildThemeFile({ ...theme, name: ' My  Midnight' })}`;

    assert.deepEqual(parseThemeFile(file), theme);
  });

  it('gives nothing but the theme, whatever else it holds', () => {
    const file = JSON.stringify({
      schemaVersion: 1,
      ...theme,
      name: '  My Midnight ',
      author: 'Someone',
      palette: { ...palette, cursor: '#fff' },
    });

    assert.deepEqual(parseThemeFile(file), theme);
  });

  itParam(
    'is refused when ${value.fault}',
    [
      { fault: 'it is not JSON', content: '{', key: 'notATheme' },
      { fault: 'it holds a list', content: '[]', key: 'notATheme' },
      { fault: 'it has no version', content: JSON.stringify(theme), key: 'notATheme' },
      { fault: 'it has another version', content: JSON.stringify({ ...theme, schemaVersion: '1' }), key: 'notATheme' },
      { fault: 'it comes from a newer devaim', content: JSON.stringify({ schemaVersion: 2 }), key: 'newerVersion' },
      { fault: 'it holds no theme', content: JSON.stringify({ schemaVersion: 1 }), key: 'wrongId' },
    ],
    ({ content, key }) => {
      assert.equal(readFault(() => parseThemeFile(content)).key, `errors.codeThemes.${key}`);
    },
  );
});

describe('checkTheme', () => {
  itParam(
    'says what is wrong, and not what is there: ${value.fault}',
    [
      { fault: 'no theme', value: null, says: text('errors.codeThemes.wrongId', { count: 80 }) },
      { fault: 'no id', value: { ...theme, id: undefined }, says: text('errors.codeThemes.wrongId', { count: 80 }) },
      { fault: 'an id with a path', value: { ...theme, id: '../settings' }, says: text('errors.codeThemes.wrongId', { count: 80 }) },
      { fault: 'no name', value: { ...theme, name: 7 }, says: text('errors.codeThemes.wrongName', { count: 60 }) },
      { fault: 'a blank name', value: { ...theme, name: '  ' }, says: text('errors.codeThemes.wrongName', { count: 60 }) },
      {
        fault: 'a name that does not show',
        value: { ...theme, name: '\u200B \u3164' },
        says: text('errors.codeThemes.wrongName', { count: 60 }),
      },
      { fault: 'a long name', value: { ...theme, name: 'n'.repeat(61) }, says: text('errors.codeThemes.wrongName', { count: 60 }) },
      { fault: 'another appearance', value: { ...theme, appearance: 'dim' }, says: text('errors.codeThemes.wrongAppearance') },
      { fault: 'a list of colors', value: { ...theme, palette: [] }, says: text('errors.codeThemes.wrongPart', { place: 'palette' }) },
      {
        fault: 'no colors of words',
        value: { ...theme, palette: { ...palette, tokens: null } },
        says: text('errors.codeThemes.wrongPart', { place: 'palette.tokens' }),
      },
      {
        fault: 'more than a color',
        value: { ...theme, palette: { ...palette, hunkBackground: 'red; color: blue' } },
        says: text('errors.codeThemes.notAColor', { place: 'palette.hunkBackground' }),
      },
      {
        fault: 'a missing color',
        value: { ...theme, palette: { ...palette, tokens: otherTokens } },
        says: text('errors.codeThemes.notAColor', { place: 'palette.tokens.keyword' }),
      },
    ],
    ({ value, says }) => {
      assert.deepEqual(
        readFault(() => checkTheme(value)),
        says,
      );
    },
  );

  it('takes from the background whether the theme is dark or light', () => {
    assert.equal(checkTheme({ ...theme, appearance: 'light' }).appearance, 'dark');
  });

  itParam(
    'writes the name ${value.shown} without what does not show',
    [
      { name: 'Nord\u200B', shown: 'Nord' },
      { name: '\u202ENord\u202C', shown: 'Nord' },
      { name: 'No\u0000rd\u001B[31m', shown: 'Nord[31m' },
      { name: ' My \n\t \u200B Nord ', shown: 'My Nord' },
      { name: 'Été 夜 🌙', shown: 'Été 夜 🌙' },
      { name: '<b>Nord</b>', shown: '<b>Nord</b>' },
      { name: '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', shown: '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}' },
      { name: '\u2764\uFE0F Red', shown: '\u2764\uFE0F Red' },
      { name: '\u0646\u06CC\u0645\u200C\u0641\u0627', shown: '\u0646\u06CC\u0645\u200C\u0641\u0627' },
      { name: '\u200D Nord\u200C \uFE0F', shown: 'Nord' },
      { name: 'Nord \uD83C', shown: 'Nord' },
      { name: `${'n'.repeat(60)}\u200B`, shown: 'n'.repeat(60) },
    ],
    ({ name, shown }) => {
      assert.equal(checkTheme({ ...theme, name }).name, shown);
    },
  );
});

describe('the free name of a theme', () => {
  itParam(
    'is "${value.free}" for "${value.name}"',
    [
      { name: 'Nord', taken: ['Dracula'], free: 'Nord' },
      { name: 'Nord', taken: ['nord'], free: 'Nord 2' },
      { name: 'Nord', taken: ['Nord', 'NORD 2'], free: 'Nord 3' },
      { name: 'Nord 2', taken: ['Nord', 'Nord 2'], free: 'Nord 3' },
      { name: 'Theme 2024', taken: ['Theme', 'Theme 2024'], free: 'Theme 2024 2' },
      { name: 'Base 16', taken: ['Base 16'], free: 'Base 16 2' },
      { name: 'Base 16', taken: ['Base 16', 'Base 16 2'], free: 'Base 16 3' },
      { name: 'Nord\uFE0F', taken: ['Nord'], free: 'Nord\uFE0F 2' },
      { name: 'n'.repeat(60), taken: ['n'.repeat(60)], free: `${'n'.repeat(58)} 2` },
      {
        name: 'n'.repeat(60),
        taken: ['n'.repeat(60), ...[2, 3, 4, 5, 6, 7, 8, 9].map((number) => `${'n'.repeat(58)} ${number}`)],
        free: `${'n'.repeat(57)} 10`,
      },
      { name: `${'n'.repeat(57)}🌙n`, taken: [`${'n'.repeat(57)}🌙n`], free: `${'n'.repeat(57)} 2` },
    ],
    ({ name, taken, free }) => {
      assert.equal(buildFreeName(name, taken), free);
    },
  );
});

describe('the id of a theme', () => {
  itParam(
    'is ${value.id} for the name "${value.name}"',
    [
      { name: 'My Midnight', taken: [], id: 'my-midnight' },
      { name: '  Été à Paris (n° 2) ', taken: [], id: 'ete-a-paris-n-2' },
      { name: 'My Midnight', taken: ['my-midnight', 'my-midnight-2'], id: 'my-midnight-3' },
      { name: '夜', taken: ['theme'], id: 'theme-2' },
      { name: 'Auto', taken: [], id: 'auto-2' },
      { name: '../..', taken: [], id: 'theme' },
    ],
    ({ name, taken, id }) => {
      const built = buildThemeId(name, new Set(taken));

      assert.deepEqual({ built, isId: isThemeId(built) }, { built: id, isId: true });
    },
  );

  itParam('is not "${value}"', ['', 'auto', 'A', 'a b', 'a--b', '-a', 'a/b', '..', 'a.b', 'a\n', 'a'.repeat(81)], (id) => {
    assert.equal(isThemeId(id), false);
  });
});
