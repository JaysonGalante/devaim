import { afterEach, describe, expect, it } from 'vitest';
import type { ProjectFolder } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProjectFolder } from '#test-support/generators/project-folder.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useCollapsedFolders, useRevealFolder } from './collapsed-folders.ts';
import { foldersQuery } from './queries.ts';

const STORAGE_KEY = 'collapsedFolders';

afterEach(() => {
  localStorage.clear();
});

async function setUp({ stored, folders = [] }: { stored?: string; folders?: ProjectFolder[] } = {}) {
  if (stored !== undefined) localStorage.setItem(STORAGE_KEY, stored);
  const devaim = createFakeDevaim();
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(foldersQuery(devaim).queryKey, folders);
  const { collapsed, reveal } = await app.mountComposable(() => ({ collapsed: useCollapsedFolders(), reveal: useRevealFolder() }));
  return { collapsed, reveal, listIds: () => [...collapsed.ids].sort(), readStored: () => localStorage.getItem(STORAGE_KEY) };
}

describe('useCollapsedFolders', () => {
  it.each([
    { reason: 'nothing is stored', stored: undefined, expected: [] },
    { reason: 'folders are stored', stored: '["bugs","squad"]', expected: ['bugs', 'squad'] },
    { reason: 'another version stored something else', stored: '{"bugs":true}', expected: [] },
    { reason: 'the list holds something else than ids', stored: '["bugs",7,null]', expected: ['bugs'] },
    { reason: 'what is stored is damaged', stored: '["bugs"', expected: [] },
  ])('starts with the folders of this computer when $reason', async ({ stored, expected }) => {
    const { listIds } = await setUp({ stored });

    expect(listIds()).toEqual(expected);
  });

  it('folds a folder, then unfolds it, and remembers each', async () => {
    const { collapsed, listIds, readStored } = await setUp({ stored: '["squad"]' });

    collapsed.toggle('bugs');
    const folded = { ids: listIds(), stored: readStored() };
    collapsed.toggle('bugs');

    expect({ folded, unfolded: { ids: listIds(), stored: readStored() } }).toEqual({
      folded: { ids: ['bugs', 'squad'], stored: '["squad","bugs"]' },
      unfolded: { ids: ['squad'], stored: '["squad"]' },
    });
  });

  it('folds several folders, unfolds some of them, then all', async () => {
    const { collapsed, listIds, readStored } = await setUp({ stored: '["squad"]' });

    collapsed.collapse(['bugs', 'imports']);
    const folded = listIds();
    collapsed.expand(['squad', 'imports']);
    const someUnfolded = listIds();
    collapsed.expandAll();

    expect({ folded, someUnfolded, allUnfolded: listIds(), stored: readStored() }).toEqual({
      folded: ['bugs', 'imports', 'squad'],
      someUnfolded: ['bugs'],
      allUnfolded: [],
      stored: '[]',
    });
  });
});

describe('useRevealFolder', () => {
  const FOLDERS = [
    generateProjectFolder({ id: 'crashes', parentId: 'bugs' }),
    generateProjectFolder({ id: 'bugs', parentId: 'squad' }),
    generateProjectFolder({ id: 'squad' }),
    generateProjectFolder({ id: 'imports' }),
  ];

  it.each([
    { folderId: 'bugs', expected: ['crashes', 'imports'] },
    { folderId: 'imports', expected: ['bugs', 'crashes', 'squad'] },
    { folderId: null, expected: ['bugs', 'crashes', 'imports', 'squad'] },
    { folderId: 'deleted', expected: ['bugs', 'crashes', 'imports', 'squad'] },
  ])('unfolds $folderId and the folders around it only', async ({ folderId, expected }) => {
    const { reveal, listIds } = await setUp({ stored: '["crashes","bugs","squad","imports"]', folders: FOLDERS });

    reveal(folderId);

    expect(listIds()).toEqual(expected);
  });
});
