import { describe, expect, it } from 'vitest';
import { isView } from './selection.ts';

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
