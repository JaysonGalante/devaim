import { describe, expect, it } from 'vitest';
import { chooseFirstSelection, isView } from './selection.ts';

describe('isView', () => {
  it.each([
    { selection: 'tasks', expected: true },
    { selection: 'settings', expected: true },
    { selection: 'help', expected: true },
    { selection: 'project-1', expected: false },
    { selection: null, expected: false },
  ])('tells a view of the window from a project: $selection', ({ selection, expected }) => {
    expect(isView(selection)).toBe(expected);
  });
});

describe('chooseFirstSelection', () => {
  const PROJECTS = [{ id: 'latest' }, { id: 'older' }];

  it.each([
    { reason: 'the project shown last', last: 'older', projects: PROJECTS, expected: 'older' },
    { reason: 'the view shown last', last: 'help', projects: PROJECTS, expected: 'help' },
    { reason: 'the view shown last, without any project', last: 'settings', projects: [], expected: 'settings' },
    { reason: 'the latest project, when the one shown last is gone', last: 'gone', projects: PROJECTS, expected: 'latest' },
    { reason: 'the latest project, the first time', last: null, projects: PROJECTS, expected: 'latest' },
    { reason: 'the welcome, when the last project is gone', last: 'gone', projects: [], expected: null },
    { reason: 'the welcome, the first time', last: null, projects: [], expected: null },
  ])('opens $reason', ({ last, projects, expected }) => {
    expect(chooseFirstSelection(last, projects)).toBe(expected);
  });
});
