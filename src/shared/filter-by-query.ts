// The items whose description holds the query, the case and the spaces around the query aside, or every item while
// the query is blank. Describe an item with the words the user reads, such as its title and its folder.
export function filterByQuery<Item>(items: readonly Item[], query: string, describe: (item: Item) => string): Item[] {
  const normalizedQuery = query.trim().toLowerCase();
  return normalizedQuery ? items.filter((item) => describe(item).toLowerCase().includes(normalizedQuery)) : [...items];
}
