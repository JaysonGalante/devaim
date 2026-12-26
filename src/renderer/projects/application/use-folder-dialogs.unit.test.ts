import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InvokeApi, ProjectFolder } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateProjectFolder } from '#test-support/generators/project-folder.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import type { TreeItem } from '../domain/project-tree.ts';
import { useCollapsedFolders } from './collapsed-folders.ts';
import { foldersQuery, projectsQuery } from './queries.ts';
import { type FolderNaming, useFolderChoice, useFolderNaming } from './use-folder-dialogs.ts';

const SQUAD = generateProjectFolder({ id: 'squad', name: 'Squad' });
const BUGS = generateProjectFolder({ id: 'bugs', name: 'Bugs', parentId: 'squad' });
const IMPORTS = generateProjectFolder({ id: 'imports', name: 'Imports' });
const CRASH = generateProject({ id: 'crash', folderId: 'bugs' });
// Its folder is gone: it shows outside every folder.
const ORPHAN = generateProject({ id: 'orphan', folderId: 'gone' });

afterEach(() => {
  localStorage.clear();
});

function setUpApp(calls: Partial<InvokeApi>) {
  localStorage.setItem('collapsedFolders', '["squad","bugs"]');
  const devaim = createFakeDevaim(calls);
  const app = createScreenApp({ devaim });
  const { queryClient } = app.data;
  queryClient.setQueryData(projectsQuery(devaim).queryKey, [CRASH, ORPHAN]);
  queryClient.setQueryData(foldersQuery(devaim).queryKey, [SQUAD, BUGS, IMPORTS]);
  return { devaim, app, listFolders: () => queryClient.getQueryData(foldersQuery(devaim).queryKey) };
}

async function setUpNaming(naming: FolderNaming, calls: Partial<InvokeApi>) {
  const { devaim, app, listFolders } = setUpApp(calls);
  const onSaved = vi.fn();
  const { dialog, collapsed } = await app.mountComposable(() => ({
    dialog: useFolderNaming(naming, { onSaved }),
    collapsed: useCollapsedFolders(),
  }));
  return { devaim, dialog, onSaved, listFolders, listCollapsed: () => [...collapsed.ids] };
}

describe('useFolderNaming', () => {
  it('creates a folder in another one, which unfolds, then tells that it is saved', async () => {
    const created = generateProjectFolder({ name: 'Crashes', parentId: 'squad' });
    const { devaim, dialog, onSaved, listFolders, listCollapsed } = await setUpNaming(
      { kind: 'create', parentId: 'squad' },
      { createFolder: () => Promise.resolve(created) },
    );

    await dialog.save('Crashes');

    expect({
      calls: devaim.createFolder.mock.calls,
      folders: listFolders(),
      collapsed: listCollapsed(),
      saves: onSaved.mock.calls.length,
      isSaving: dialog.isSaving.value,
    }).toEqual({
      calls: [[{ name: 'Crashes', parentId: 'squad' }]],
      folders: [SQUAD, BUGS, IMPORTS, created],
      collapsed: ['bugs'],
      saves: 1,
      isSaving: false,
    });
  });

  it('renames a folder, and leaves the folds as they are', async () => {
    const { devaim, dialog, onSaved, listFolders, listCollapsed } = await setUpNaming(
      { kind: 'rename', folder: BUGS },
      { updateFolder: (_, { name = '' }) => Promise.resolve({ ...BUGS, name }) },
    );

    await dialog.save('Defects');

    expect({
      calls: devaim.updateFolder.mock.calls,
      names: listFolders()?.map(({ name }) => name),
      collapsed: listCollapsed(),
      saves: onSaved.mock.calls.length,
    }).toEqual({
      calls: [['bugs', { name: 'Defects' }]],
      names: ['Squad', 'Defects', 'Imports'],
      collapsed: ['squad', 'bugs'],
      saves: 1,
    });
  });

  it('saves once at a time, and tells why a save failed until the next one starts', async () => {
    const failure = new Error('EACCES');
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['createFolder']>, ProjectFolder>();
    const { dialog, onSaved } = await setUpNaming({ kind: 'create', parentId: null }, { createFolder: call });
    const read = () => ({ isSaving: dialog.isSaving.value, error: dialog.error.value, failures: dialog.failures.value });

    const first = dialog.save('Crashes');
    const ignored = dialog.save('Crashes');
    const saving = read();
    answers[0]?.reject(failure);
    await Promise.all([first, ignored]);
    const failed = read();
    const second = dialog.save('Crashes');
    const again = read();
    answers[1]?.resolve(generateProjectFolder());
    await second;

    expect({ saving, failed, again, calls: call.mock.calls.length, saves: onSaved.mock.calls.length }).toEqual({
      saving: { isSaving: true, error: null, failures: 0 },
      failed: { isSaving: false, error: failure, failures: 1 },
      again: { isSaving: true, error: null, failures: 1 },
      calls: 2,
      saves: 1,
    });
  });
});

describe('useFolderChoice', () => {
  async function setUpChoice(item: TreeItem, calls: Partial<InvokeApi> = {}) {
    const { devaim, app } = setUpApp(calls);
    const onSaved = vi.fn();
    const { dialog, collapsed } = await app.mountComposable(() => ({
      dialog: useFolderChoice(item, { onSaved }),
      collapsed: useCollapsedFolders(),
    }));
    return { devaim, dialog, onSaved, listCollapsed: () => [...collapsed.ids] };
  }

  it.each<{ item: TreeItem; expected: object }>([
    { item: { kind: 'project', id: 'crash' }, expected: { current: 'bugs', values: ['', 'imports', 'squad', 'bugs'] } },
    { item: { kind: 'folder', id: 'squad' }, expected: { current: '', values: ['', 'imports'] } },
    { item: { kind: 'project', id: 'orphan' }, expected: { current: '', values: ['', 'imports', 'squad', 'bugs'] } },
  ])('offers the folders that the $item.kind can go in, from the one that holds it', async ({ item, expected }) => {
    const { dialog } = await setUpChoice(item);

    expect({ current: dialog.currentFolderId, values: dialog.options.value.map(({ value }) => value) }).toEqual(expected);
  });

  it.each([
    { choice: 'squad', folderId: 'squad', collapsed: ['bugs'] },
    { choice: '', folderId: null, collapsed: ['squad', 'bugs'] },
  ])('moves the item to the folder "$choice", which unfolds, then tells that it is saved', async ({ choice, folderId, collapsed }) => {
    const { devaim, dialog, onSaved, listCollapsed } = await setUpChoice(
      { kind: 'project', id: 'crash' },
      { updateProject: () => Promise.resolve({ ...CRASH, folderId }) },
    );

    await dialog.save(choice);

    expect({ calls: devaim.updateProject.mock.calls, collapsed: listCollapsed(), saves: onSaved.mock.calls.length }).toEqual({
      calls: [['crash', { folderId }]],
      collapsed,
      saves: 1,
    });
  });
});
