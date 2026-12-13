import { readJsonFile, writeJsonFile } from './json-file.ts';

export interface Collection<Item extends { id: string }> {
  fetchAll(): Item[];
  fetch(id: string): Item;
  has(id: string): boolean;
  insert(item: Item): void;
  update(id: string, changes: Partial<Item>): Item;
  remove(id: string): void;
  replaceAll(items: Item[]): void;
}

export function createJsonCollection<Item extends { id: string }>({
  filePath,
  itemLabel,
  insertPosition,
}: {
  filePath: () => string;
  itemLabel: string;
  insertPosition: 'first' | 'last';
}): Collection<Item> {
  const fetchAll = () => readJsonFile<Item[]>(filePath(), []);
  const save = (items: Item[]) => writeJsonFile(filePath(), items);

  return {
    fetchAll,
    fetch(id) {
      const item = fetchAll().find((candidate) => candidate.id === id);
      if (!item) throw new Error(`No ${itemLabel} with id ${id}.`);
      return item;
    },
    has(id) {
      return fetchAll().some((candidate) => candidate.id === id);
    },
    insert(item) {
      save(insertPosition === 'first' ? [item, ...fetchAll()] : [...fetchAll(), item]);
    },
    update(id, changes) {
      const items = fetchAll();
      const index = items.findIndex((candidate) => candidate.id === id);
      if (index === -1) throw new Error(`No ${itemLabel} with id ${id}.`);
      const updatedItem = { ...items[index], ...changes } as Item;
      items[index] = updatedItem;
      save(items);
      return updatedItem;
    },
    remove(id) {
      save(fetchAll().filter((candidate) => candidate.id !== id));
    },
    replaceAll(items) {
      save(items);
    },
  };
}
