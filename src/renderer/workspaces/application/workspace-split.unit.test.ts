import { afterEach, describe, expect, it } from 'vitest';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useWorkspaceSplit } from './workspace-split.ts';

const STORAGE_KEY = 'workspaceSplit';

afterEach(() => {
  localStorage.clear();
});

describe('useWorkspaceSplit', () => {
  it.each([
    { reason: 'this computer remembers one', stored: '0.62', expected: 0.62 },
    { reason: 'the user never moved the divider', stored: null, expected: Number.NaN },
    { reason: 'what is stored is damaged', stored: 'wide', expected: Number.NaN },
  ])('starts at $expected when $reason', async ({ stored, expected }) => {
    if (stored !== null) localStorage.setItem(STORAGE_KEY, stored);

    const split = await createScreenApp().mountComposable(() => useWorkspaceSplit());

    expect(split.ratio).toBe(expected);
  });

  it('is the same for every project, and is remembered once a move ends', async () => {
    const app = createScreenApp();
    const [first, second] = [await app.mountComposable(() => useWorkspaceSplit()), await app.mountComposable(() => useWorkspaceSplit())];

    first.ratio = 0.3;
    const whileMoving = { other: second.ratio, stored: localStorage.getItem(STORAGE_KEY) };
    first.keep(0.3);

    expect({ whileMoving, stored: localStorage.getItem(STORAGE_KEY) }).toEqual({
      whileMoving: { other: 0.3, stored: null },
      stored: '0.3',
    });
  });
});
