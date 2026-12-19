import { describe, expect, it } from 'vitest';
import { createGateways, createQueryClient } from '#renderer/main.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { formatFileSize, formatRelativeTime } from './format.ts';
import { renderText } from './render-text.ts';
import { connectWindowData } from './window-data.ts';

// The old window reads its language from the window data: here, a window in French.
const devaim = createFakeDevaim();
devaim.appLanguage = 'fr';
connectWindowData({ queryClient: createQueryClient(), ...createGateways(devaim) });

describe('formatRelativeTime', () => {
  it('says how long ago a date was in the language of the window', () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();

    expect(renderText(formatRelativeTime(twoHoursAgo))).toBe('il y a 2 heures');
  });
});

describe('formatFileSize', () => {
  it('says the size of a file in the language of the window', () => {
    expect(formatFileSize(205_612_277)).toBe('206\u202fMo');
  });
});
