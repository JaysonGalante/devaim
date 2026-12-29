import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BUILT_IN_THEMES } from '#shared/code-viewer-themes/built-in-themes.ts';
import { generateCodeViewerTheme } from '#test-support/generators/code-viewer-theme.ts';
import { itParam } from '#test-support/it-param.ts';
import { buildThemeFile, buildThemeId, checkTheme, isThemeId, parseThemeFile } from './theme-file.ts';

const theme = generateCodeViewerTheme({ id: 'my-midnight', name: 'My Midnight' });
const { palette } = theme;
const { keyword: _keyword, ...otherTokens } = palette.tokens;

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
      { fault: 'it is not JSON', content: '{', says: /^Error: The file is not JSON\.$/ },
      { fault: 'it holds a list', content: '[]', says: /The file is not a JSON object/ },
      { fault: 'it has no version', content: JSON.stringify(theme), says: /schemaVersion is not 1/ },
      { fault: 'it has another version', content: JSON.stringify({ ...theme, schemaVersion: 2 }), says: /schemaVersion is not 1/ },
    ],
    ({ content, says }) => {
      assert.throws(() => parseThemeFile(content), says);
    },
  );
});

describe('checkTheme', () => {
  itParam(
    'says that ${value.says}, for ${JSON.stringify(value.value)?.slice(0, 60)}',
    [
      { value: null, says: 'The theme is not a JSON object' },
      { value: { ...theme, id: undefined }, says: 'id is not words in small letters' },
      { value: { ...theme, id: '../settings' }, says: 'id is not words in small letters' },
      { value: { ...theme, name: '  ' }, says: 'name is not a text of 1 to 60 characters' },
      { value: { ...theme, name: 'n'.repeat(61) }, says: 'name is not a text of 1 to 60 characters' },
      { value: { ...theme, appearance: 'dim' }, says: 'appearance is not "dark" or "light"' },
      { value: { ...theme, palette: [] }, says: 'palette is not a JSON object' },
      { value: { ...theme, palette: { ...palette, tokens: null } }, says: 'palette.tokens is not a JSON object' },
      {
        value: { ...theme, palette: { ...palette, hunkBackground: 'red; color: blue' } },
        says: 'palette.hunkBackground is not a color',
      },
      { value: { ...theme, palette: { ...palette, tokens: otherTokens } }, says: 'palette.tokens.keyword is not a color' },
    ],
    ({ value, says }) => {
      assert.throws(
        () => checkTheme(value),
        (error: Error) => error.message.includes(says),
      );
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
