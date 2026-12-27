import { describe, expect, it } from 'vitest';
import type { ConfluenceTree, PageLocalState } from '#shared/contract';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import { generatePageNode } from '#test-support/generators/page-node.ts';
import { buildPageFileName, describeCopy, findPageId, hasLocalChanges, isCopyOld } from './page-copies.ts';

const COPIED_AT = '2026-12-25T10:00:00.000Z';
const TREE: ConfluenceTree = {
  syncedAt: COPIED_AT,
  root: generatePageNode({
    id: '100',
    localState: 'synced',
    children: [generatePageNode({ id: '101', localState: 'synced' }), generatePageNode({ id: '102', localState: 'changed' })],
  }),
};
const AGE = text('shared.format.justNow');

describe('the file of the copy of a page', () => {
  it('is found from the page, and the page from the file', () => {
    const fileName = buildPageFileName('101');

    expect([fileName, findPageId(fileName)]).toEqual(['confluence/pages/101.md', '101']);
  });

  it.each(['confluence/synced/101.md', 'confluence/pages/101.md.tmp', 'confluence/pages/draft.md', 'confluence/index.md', 'issue.md'])(
    'is not %s',
    (fileName) => {
      expect(findPageId(fileName)).toBeNull();
    },
  );
});

describe('hasLocalChanges', () => {
  const treeOf = (localState: PageLocalState | undefined): ConfluenceTree => ({
    syncedAt: COPIED_AT,
    root: generatePageNode({ children: [generatePageNode({ children: [generatePageNode({ localState })] })] }),
  });

  it.each([
    { localState: 'synced', expected: false },
    { localState: undefined, expected: false },
    { localState: 'changed', expected: true },
    { localState: 'conflict', expected: true },
    { localState: 'left', expected: true },
  ] as const)('gives $expected for a page under others that is $localState', ({ localState, expected }) => {
    expect(hasLocalChanges(treeOf(localState))).toBe(expected);
  });

  it('sees a change of the root page too', () => {
    expect(hasLocalChanges({ syncedAt: COPIED_AT, root: generatePageNode({ localState: 'changed' }) })).toBe(true);
  });
});

describe('isCopyOld', () => {
  it.each([
    { tree: null, minutes: 0, expected: true },
    { tree: TREE, minutes: 0, expected: false },
    { tree: TREE, minutes: 10, expected: false },
    { tree: TREE, minutes: 11, expected: true },
  ])('gives $expected $minutes minutes after the copy', ({ tree, minutes, expected }) => {
    expect(isCopyOld(tree, new Date(COPIED_AT).getTime() + minutes * 60 * 1000)).toBe(expected);
  });
});

describe('describeCopy', () => {
  const COPIED = { tree: TREE, age: AGE, isSyncing: false, syncError: null, pushedPageId: null };
  const news = (words: Text) => ({ text: words, isNews: true });
  const synced = news(text('dri.confluencePages.synced', { time: AGE }));

  it.each([
    { state: 'the copy is not read yet', copy: { tree: undefined, age: null }, expected: null },
    { state: 'the pages were never copied', copy: { tree: null, age: null }, expected: news(text('dri.confluencePages.notSyncedYet')) },
    { state: 'the pages are copied', copy: {}, expected: synced },
    {
      state: 'a sync runs, after one that failed',
      copy: { isSyncing: true, syncError: new Error('No network') },
      expected: news(text('dri.confluencePages.syncing')),
    },
    {
      state: 'the last sync failed',
      copy: { syncError: new Error('No network'), pushedPageId: '102' },
      expected: news(text('dri.confluencePages.syncFailed', { error: text('errors.unexpected', { message: 'No network' }) })),
    },
    {
      state: 'the copy is no longer new',
      copy: { age: rawText('2 minutes ago') },
      expected: { text: text('dri.confluencePages.synced', { time: rawText('2 minutes ago') }), isNews: false },
    },
    {
      state: 'the user pushed a page, after a sync that failed',
      copy: { pushedPageId: '101', syncError: new Error('No network') },
      expected: news(text('dri.confluencePages.pushed')),
    },
    { state: 'the page pushed changed since', copy: { pushedPageId: '102' }, expected: synced },
    { state: 'the page pushed left Confluence', copy: { pushedPageId: '103' }, expected: synced },
  ])('says how the copy goes: $state', ({ copy, expected }) => {
    expect(describeCopy({ ...COPIED, ...copy })).toEqual(expected);
  });
});
