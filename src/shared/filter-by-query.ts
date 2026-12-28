// The accents of the Latin, the Greek and the Cyrillic letters only. The marks of other scripts, such as Japanese, make other letters.
const ACCENT_OR_APOSTROPHE = /[\u0300-\u036f'’]/g;

// The items whose description holds the query, or every item while the query is blank. The case, the accents, the apostrophes and the
// spaces around the query do not count: "rose pine" finds Rosé Pine. Describe an item with the words the user reads, such as its title
// and its folder.
export function filterByQuery<Item>(items: readonly Item[], query: string, describe: (item: Item) => string): Item[] {
  const normalizedQuery = normalize(query.trim());
  return normalizedQuery ? items.filter((item) => normalize(describe(item)).includes(normalizedQuery)) : [...items];
}

function normalize(words: string): string {
  return words.normalize('NFD').replaceAll(ACCENT_OR_APOSTROPHE, '').normalize('NFC').toLowerCase();
}
