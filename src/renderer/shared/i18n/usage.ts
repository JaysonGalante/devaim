import type { Language } from '#shared/i18n/languages.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';

const SMALLEST_COST = 0.01;

// A part of a whole, from 0 to 1, in whole percents: "38%".
export function formatShare(share: number, language: Language): string {
  return new Intl.NumberFormat(language, { style: 'percent' }).format(share);
}

// A count of tokens, in short: "950", "76K", "1.2M".
export function formatTokenCount(count: number, language: Language): string {
  return new Intl.NumberFormat(language, { notation: 'compact' }).format(count);
}

// A cost in US dollars, to the cent: "$0.42". A smaller one says that it is under a cent.
export function formatCost(dollars: number, language: Language): Text {
  const format = (amount: number) =>
    new Intl.NumberFormat(language, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' }).format(amount);
  return dollars < SMALLEST_COST ? text('shared.format.costUnder', { cost: format(SMALLEST_COST) }) : rawText(format(dollars));
}
