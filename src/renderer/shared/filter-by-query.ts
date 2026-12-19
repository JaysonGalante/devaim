import { filterByQuery as filterByDescription } from '#shared/filter-by-query.ts';
import type { Text } from '#shared/i18n/text.ts';
import { renderText } from './render-text.ts';

export function filterByQuery<Item>(items: Item[], query: string, describe: (item: Item) => Text | string): Item[] {
  return filterByDescription(items, query, (item) => renderText(describe(item)));
}
