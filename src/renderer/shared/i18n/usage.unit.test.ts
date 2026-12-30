import { describe, expect, it } from 'vitest';
import { type Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { formatCost, formatShare, formatTokenCount } from './usage.ts';

// French puts spaces that do not break before its signs.
const unbreak = (words: string) => words.replaceAll(/[\u00a0\u202f]/g, ' ');

describe('the numbers of a conversation', () => {
  it.each([
    { language: 'en', expected: ['38%', '76K', '1.2M', '$0.42', '$12.00', 'under $0.01'] },
    { language: 'fr', expected: ['38 %', '76 k', '1,2 M', '0,42 $', '12,00 $', 'moins de 0,01 $'] },
  ] satisfies Array<{ language: Language; expected: string[] }>)('are written in "$language"', ({ language, expected }) => {
    const costs = [0.42, 12, 0.004].map((cost) => createTextRenderer(language)(formatCost(cost, language)));

    const written = [formatShare(0.38, language), formatTokenCount(76_000, language), formatTokenCount(1_240_000, language), ...costs];

    expect(written.map(unbreak)).toEqual(expected);
  });
});
