import { describe, expect, it } from 'vitest';
import { AUTO_CODE_VIEWER_THEME_ID } from '#shared/contract';
import { BUILT_IN_THEMES } from '#shared/code-viewer-themes/built-in-themes.ts';
import { changePaletteColor } from '#shared/code-viewer-themes/palette.ts';
import { generateCodeViewerTheme } from '#test-support/generators/code-viewer-theme.ts';
import { findChoice, findShownTheme, listThemes, searchThemes } from './themes.ts';

const [firstTheme] = BUILT_IN_THEMES;
if (!firstTheme) throw new Error('devaim ships no theme.');
const CHANGED = { ...firstTheme, palette: changePaletteColor(firstTheme.palette, 'keyword', '#ff0000') };
const MINE = generateCodeViewerTheme({ id: 'mine', name: 'Mine' });

describe('the list of the themes', () => {
  it('has those of the user first, then those of devaim in their order, each in the colors that the user saved', () => {
    const themes = listThemes([CHANGED, MINE]);

    expect(themes.map(({ theme }) => theme.id)).toEqual(['mine', ...BUILT_IN_THEMES.map(({ id }) => id)]);
    expect(themes.slice(0, 3)).toEqual([
      { theme: MINE, isBuiltIn: false, isModified: false },
      { theme: CHANGED, isBuiltIn: true, isModified: true },
      { theme: BUILT_IN_THEMES[1], isBuiltIn: true, isModified: false },
    ]);
  });

  it('is searched by name, whatever the case', () => {
    const themes = listThemes([MINE]);
    const search = (query: string) => searchThemes(themes, query).map(({ theme }) => theme.name);

    expect({ found: search('CATPPUCCIN l'), mine: search('min'), none: search('zzz'), all: search(' ').length }).toEqual({
      found: ['Catppuccin Latte'],
      mine: ['Mine'],
      none: [],
      all: 33,
    });
  });
});

describe('the theme of the code', () => {
  it.each([
    { id: 'nord', isDark: false, choice: 'nord', name: 'Nord' },
    { id: 'mine', isDark: true, choice: 'mine', name: 'Mine' },
    { id: AUTO_CODE_VIEWER_THEME_ID, isDark: true, choice: 'auto', name: 'Devaim Dark' },
    { id: AUTO_CODE_VIEWER_THEME_ID, isDark: false, choice: 'auto', name: 'Devaim Light' },
    { id: 'gone', isDark: true, choice: 'auto', name: 'Devaim Dark' },
    { id: undefined, isDark: false, choice: 'auto', name: 'Devaim Light' },
  ])('is $name when the settings hold $id, in a dark window: $isDark', ({ id, isDark, choice, name }) => {
    const themes = listThemes([MINE]);

    const found = findChoice(themes, id);

    expect({ choice: found, name: findShownTheme(themes, found, isDark).theme.name }).toEqual({ choice, name });
  });

  it('is the theme of devaim that the user changed, for Auto too', () => {
    expect(findShownTheme(listThemes([CHANGED]), AUTO_CODE_VIEWER_THEME_ID, true).theme).toEqual(CHANGED);
  });
});
