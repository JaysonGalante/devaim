import { describe, expect, it } from 'vitest';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { type TreeEntry, buildFileTree, filterFileTree, listFileEntries, matchFileEntries } from './changed-file-tree.ts';

function labels(entries: readonly TreeEntry[]): unknown[] {
  return entries.map((entry) => (entry.kind === 'folder' ? [entry.name, labels(entry.children)] : entry.name));
}

describe('the changed file tree', () => {
  it('filters by filename or path segment without recompressing matching ancestors', () => {
    const matched = generateChangedFile({ path: 'src/ui/row.vue' });
    const model = generateChangedFile({ path: 'src/domain/rows.ts' });
    const files = [matched, model, generateChangedFile({ path: 'lib/row.vue' })];
    const entries = listFileEntries(files, new Map([[model, 2]]));
    const tree = buildFileTree(entries);

    const matchingPath = matchFileEntries(entries, ' SRC/UI ');
    const matchingName = matchFileEntries(entries, 'ROW.VUE');
    const filtered = filterFileTree(tree, new Set(matchingPath));

    expect({
      matchingPath: matchingPath.map(({ file }) => file.path),
      matchingName: matchingName.map(({ file }) => file.path),
      tree: labels(filtered),
      foldedTotals: filtered[0],
    }).toEqual({
      matchingPath: [matched.path],
      matchingName: [matched.path, 'lib/row.vue'],
      tree: [['src', [['ui', ['row.vue']]]]],
      foldedTotals: expect.objectContaining({ name: 'src', fileCount: 2, commentCount: 2 }) as unknown,
    });
  });

  it('compresses directory chains up to a split or a directory with a file', () => {
    const files = ['src/renderer/git/ui/list.vue', 'README.md', 'src/renderer/git/index.ts', 'src/renderer/git/domain/changes.ts'].map(
      (path) => generateChangedFile({ path }),
    );

    const tree = buildFileTree(listFileEntries(files, new Map()));

    expect(labels(tree)).toEqual([['src/renderer/git', [['domain', ['changes.ts']], ['ui', ['list.vue']], 'index.ts']], 'README.md']);
  });

  it('orders sibling folders and files without changing the order for Flat', () => {
    const paths = ['z/c.ts', 'c.ts', 'a/z.ts', 'a.ts', 'm/m.ts', 'b.ts', 'a/a.ts', 'a/m.ts'];
    const files = paths.map((path) => generateChangedFile({ path }));

    const entries = listFileEntries(files, new Map());
    const tree = buildFileTree(entries);

    expect({
      flat: entries.map(({ file }) => file.path),
      tree: labels(tree),
    }).toEqual({
      flat: paths,
      tree: [['a', ['a.ts', 'm.ts', 'z.ts']], ['m', ['m.ts']], ['z', ['c.ts']], 'a.ts', 'b.ts', 'c.ts'],
    });
  });

  it('counts descendants and their comments, even when two entries have the same path', () => {
    const deleted = generateChangedFile({ path: 'src/ui/row.vue', status: 'D' });
    const untracked = generateChangedFile({ path: deleted.path, status: 'U', isUntracked: true });
    const model = generateChangedFile({ path: 'src/domain/rows.ts' });
    const unrelated = generateChangedFile({ path: 'docs/changes.md' });
    const counts = new Map([
      [untracked, 2],
      [model, 3],
      [unrelated, 7],
    ]);

    const entries = listFileEntries([model, deleted, unrelated, untracked], counts);
    const tree = buildFileTree(entries);

    expect(new Set(entries.map(({ key }) => key)).size).toBe(4);
    expect(tree).toMatchObject([
      { name: 'docs', fileCount: 1, commentCount: 7 },
      {
        name: 'src',
        fileCount: 3,
        commentCount: 5,
        children: [
          { name: 'domain', fileCount: 1, commentCount: 3 },
          { name: 'ui', fileCount: 2, commentCount: 2, children: [{ file: deleted }, { file: untracked }] },
        ],
      },
    ]);
  });
});
