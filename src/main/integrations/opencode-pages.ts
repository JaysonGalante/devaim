// The most that OpenCode gives in one answer.
export const PAGE_SIZE = 200;

interface Page<Item> {
  readonly data: readonly Item[];
  readonly cursor: { readonly next?: string | null };
}

// All that a list of OpenCode holds. OpenCode gives a cursor on the last page too: only a page that is not full tells the end.
export async function readPages<Item>(readPage: (cursor: string | undefined) => Promise<Page<Item>>): Promise<Item[]> {
  const items: Item[] = [];
  let page = await readPage(undefined);
  items.push(...page.data);
  while (page.data.length === PAGE_SIZE && page.cursor.next) {
    page = await readPage(page.cursor.next);
    items.push(...page.data);
  }
  return items;
}
