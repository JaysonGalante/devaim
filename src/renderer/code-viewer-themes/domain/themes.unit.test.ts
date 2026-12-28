import { describe, expect, it } from 'vitest';
import { AUTO_CODE_VIEWER_THEME_ID } from '#shared/contract';
import { findTheme, searchThemes } from './themes.ts';

describe('the theme of the code', () => {
  it.each([
    { id: 'nord', name: 'Nord' },
    { id: 'devaim-light', name: 'Devaim Light' },
    { id: AUTO_CODE_VIEWER_THEME_ID, name: undefined },
    { id: 'gone', name: undefined },
    { id: undefined, name: undefined },
  ])('is $name when the settings hold $id', ({ id, name }) => {
    expect(findTheme(id)?.name).toBe(name);
  });
});

describe('the search of a theme', () => {
  it('looks in the names, whatever the case, and gives all of them without a query', () => {
    expect({
      found: searchThemes('CATPPUCCIN l').map(({ name }) => name),
      none: searchThemes('zzz'),
      all: searchThemes(' ').length,
    }).toEqual({
      found: ['Catppuccin Latte'],
      none: [],
      all: 32,
    });
  });
});
