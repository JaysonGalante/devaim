import type { Text } from '#shared/i18n/text.ts';
import { renderText } from './render-text.ts';

export function filterByQuery<Item>(items: Item[], query: string, describe: (item: Item) => Text | string): Item[] {
  const normalizedQuery = query.trim().toLowerCase();
  return normalizedQuery ? items.filter((item) => renderText(describe(item)).toLowerCase().includes(normalizedQuery)) : items;
}
