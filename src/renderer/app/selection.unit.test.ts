import { describe, expect, it } from 'vitest';
import { chooseFirstSelection, isView } from './selection.ts';

describe('isView', () => {
  it.each([
    { selection: 'overview', expected: true },
    { selection: 'tasks', expected: true },
    { selection: 'settings', expected: true },
    { selection: 'help', expected: true },
    { selection: 'project-1', expected: false },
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
    { reason: 'the Overview, when the project shown last is gone', last: 'gone', projects: PROJECTS, expected: 'overview' },
    { reason: 'the Overview, the first time', last: null, projects: PROJECTS, expected: 'overview' },
    { reason: 'the Overview, without any project', last: 'gone', projects: [], expected: 'overview' },
  ])('opens $reason', ({ last, projects, expected }) => {
    expect(chooseFirstSelection(last, projects)).toBe(expected);
  });
});
