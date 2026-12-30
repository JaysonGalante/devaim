import { describe, expect, it } from 'vitest';
import { generateBranchChanges } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { buildFileTree, filterFileTree, listFileEntries, listTreeRows, matchFileEntries } from './changed-file-tree.ts';
import { listFileGroups } from './changes-views.ts';
import { findFileStep } from './file-stepper.ts';

describe('the file stepper', () => {
  it('distinguishes the same file object when it belongs to different scopes', () => {
    const file = generateChangedFile({ path: 'same.ts' });
    const changes = generateBranchChanges({
      uncommitted: [file],
      committed: { files: [file], commits: [], hasOlderCommits: false },
    });
    const groups = listFileGroups('branch', changes, undefined);
    const shown = groups.map((group) => ({ group, rows: listTreeRows(listFileEntries(group.files, new Map()), () => false) }));

    const steps = groups.map(({ scope }) => findFileStep(shown, { file, scope }));

    expect(steps.map(({ position }) => position)).toEqual([1, 2]);
  });

  it('uses the visual order of open folders across groups, including the first and last positions', () => {
    const hidden = generateChangedFile({ path: 'src/agent/hidden.ts' });
    const root = generateChangedFile({ path: 'z.ts' });
    const first = generateChangedFile({ path: 'code/first.ts' });
    const last = generateChangedFile({ path: root.path });
    const changes = generateBranchChanges({
      uncommitted: [root, hidden, first],
      committed: { files: [last], commits: [], hasOlderCommits: false },
    });
    const groups = listFileGroups('branch', changes, undefined);
    const [notCommitted, alreadyCommitted] = groups;
    if (!notCommitted || !alreadyCommitted) throw new Error('Expected both branch groups');
    const shown = groups.map((group) => ({
      group,
      rows: listTreeRows(buildFileTree(listFileEntries(group.files, new Map())), ({ path }) => path === 'src/agent'),
    }));
    const uncommitted = notCommitted.scope;
    const committed = alreadyCommitted.scope;

    const start = findFileStep(shown, { file: first, scope: uncommitted });
    const middle = findFileStep(shown, { file: root, scope: uncommitted });
    const end = findFileStep(shown, { file: last, scope: committed });
    const folded = findFileStep(shown, { file: hidden, scope: uncommitted });

    expect({ start, middle, end, folded }).toEqual({
      start: { position: 1, total: 3, previous: undefined, next: { file: root, scope: uncommitted } },
      middle: { position: 2, total: 3, previous: { file: first, scope: uncommitted }, next: { file: last, scope: committed } },
      end: { position: 3, total: 3, previous: { file: root, scope: uncommitted }, next: undefined },
      folded: { position: null, total: 3, previous: undefined, next: undefined },
    });
  });

  it('reflects exactly the filtered Flat or Tree rows', () => {
    const first = generateChangedFile({ path: 'src/z.ts' });
    const excluded = generateChangedFile({ path: 'readme.md' });
    const last = generateChangedFile({ path: 'src/a.ts' });
    const middle = generateChangedFile({ path: 'src/m.ts' });
    const files = [first, excluded, last, middle];
    const [group] = listFileGroups('uncommitted', generateBranchChanges({ uncommitted: files }), undefined);
    if (!group) throw new Error('Expected the uncommitted group');
    const entries = listFileEntries(files, new Map());
    const matches = matchFileEntries(entries, '.ts');
    const flat = [{ group, rows: listTreeRows(matches, () => false) }];
    const tree = [{ group, rows: listTreeRows(filterFileTree(buildFileTree(entries), new Set(matches)), () => false) }];

    const choose = (file: typeof first) => ({ file, scope: group.scope });
    const current = choose(middle);

    expect({
      flat: findFileStep(flat, current),
      tree: findFileStep(tree, current),
      hidden: findFileStep(tree, choose(excluded)),
    }).toEqual({
      flat: { position: 3, total: 3, previous: choose(last), next: undefined },
      tree: { position: 2, total: 3, previous: choose(last), next: choose(first) },
      hidden: { position: null, total: 3, previous: undefined, next: undefined },
    });
  });
});
