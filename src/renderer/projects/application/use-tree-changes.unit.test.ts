import { afterEach, describe, expect, it } from 'vitest';
import type { FolderDeletion, InvokeApi } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateProjectFolder } from '#test-support/generators/project-folder.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useCollapsedFolders } from './collapsed-folders.ts';
import { foldersQuery, projectsQuery } from './queries.ts';
import { useTreeChanges } from './use-tree-changes.ts';

const SQUAD = generateProjectFolder({ id: 'squad' });
const BUGS = generateProjectFolder({ id: 'bugs', parentId: 'squad' });
const SPIKE = generateProject({ id: 'spike' });
const CRASH = generateProject({ id: 'crash', folderId: 'bugs' });
const FAILURE = { projectId: 'crash', name: 'Crash', explanation: null, error: text('errors.unexpected', { message: 'locked' }) };

afterEach(() => {
  localStorage.clear();
});

async function setUp(calls: Partial<InvokeApi> = {}) {
  localStorage.setItem('collapsedFolders', '["squad","bugs"]');
  const devaim = createFakeDevaim(calls);
  const app = createScreenApp({ devaim });
  const { queryClient } = app.data;
  queryClient.setQueryData(projectsQuery(devaim).queryKey, [SPIKE, CRASH]);
  queryClient.setQueryData(foldersQuery(devaim).queryKey, [SQUAD, BUGS]);
  const { changes, collapsed } = await app.mountComposable(() => ({ changes: useTreeChanges(), collapsed: useCollapsedFolders() }));
  return {
    devaim,
    changes,
    listCollapsed: () => [...collapsed.ids],
    listFolderIds: () => queryClient.getQueryData(projectsQuery(devaim).queryKey)?.map(({ folderId }) => folderId),
    listParentIds: () => queryClient.getQueryData(foldersQuery(devaim).queryKey)?.map(({ parentId }) => parentId),
  };
}

describe('useTreeChanges', () => {
  it('moves a project to the folder it is dropped on, which unfolds with the folders around it', async () => {
    const { devaim, changes, listCollapsed, listFolderIds } = await setUp({
      updateProject: (_, { folderId = null }) => Promise.resolve({ ...SPIKE, folderId }),
    });

    await changes.dropItem({ kind: 'project', id: 'spike' }, 'bugs');

    expect({ calls: devaim.updateProject.mock.calls, folderIds: listFolderIds(), collapsed: listCollapsed() }).toEqual({
      calls: [['spike', { folderId: 'bugs' }]],
      folderIds: ['bugs', 'bugs'],
      collapsed: [],
    });
  });

  it('moves a folder out of every folder, which unfolds nothing', async () => {
    const { devaim, changes, listCollapsed, listParentIds } = await setUp({
      updateFolder: (_, { parentId = null }) => Promise.resolve({ ...BUGS, parentId }),
    });

    await changes.dropItem({ kind: 'folder', id: 'bugs' }, null);

    expect({ calls: devaim.updateFolder.mock.calls, parentIds: listParentIds(), collapsed: listCollapsed() }).toEqual({
      calls: [['bugs', { parentId: null }]],
      parentIds: [null, null],
      collapsed: ['squad', 'bugs'],
    });
  });

  it('tells why a drop failed until the next one starts, counts each failure, and unfolds nothing', async () => {
    const failure = new Error('EACCES');
    const { call, answers } = answerWhenTold<Parameters<InvokeApi['updateProject']>, typeof SPIKE>();
    const { changes, listCollapsed } = await setUp({ updateProject: call });
    const read = () => ({ error: changes.dropError.value, failures: changes.dropFailures.value });
    const drop = () => changes.dropItem({ kind: 'project', id: 'spike' }, 'bugs');

    const first = drop();
    answers[0]?.reject(failure);
    await first;
    const failed = read();
    const collapsed = listCollapsed();
    const second = drop();
    const again = read();
    answers[1]?.resolve({ ...SPIKE, folderId: 'bugs' });
    await second;

    expect({ failed, collapsed, again, worked: read() }).toEqual({
      failed: { error: failure, failures: 1 },
      collapsed: ['squad', 'bugs'],
      again: { error: null, failures: 1 },
      worked: { error: null, failures: 1 },
    });
  });

  it.each<{ reason: string; answer: FolderDeletion | null; expected: object }>([
    {
      reason: 'the folder is deleted with its projects',
      answer: { projects: [SPIKE], folders: [SQUAD], failures: [] },
      expected: { removedProjectIds: ['crash'], problem: null },
    },
    {
      reason: 'a project could not be deleted',
      answer: { projects: [SPIKE, CRASH], folders: [SQUAD, BUGS], failures: [FAILURE] },
      expected: { removedProjectIds: [], problem: { kind: 'projects-left', failures: [FAILURE] } },
    },
    { reason: 'the user did not confirm', answer: null, expected: { removedProjectIds: [], problem: null } },
  ])('tells what a deletion removed, and what is left: $reason', async ({ answer, expected }) => {
    const { devaim, changes } = await setUp({ deleteFolder: () => Promise.resolve(answer) });

    const result = await changes.deleteFolder('bugs');

    expect({ result, calls: devaim.deleteFolder.mock.calls }).toEqual({ result: expected, calls: [['bugs']] });
  });

  it('tells why a deletion failed', async () => {
    const failure = new Error('No folder with id bugs.');
    const { changes } = await setUp({ deleteFolder: () => Promise.reject(failure) });

    const result = await changes.deleteFolder('bugs');

    expect(result).toEqual({ removedProjectIds: [], problem: { kind: 'failed', error: failure } });
  });

  it('gives the folders being deleted, each until its own deletion ends, even when it fails', async () => {
    const { call, answers } = answerWhenTold<[string], FolderDeletion | null>();
    const { changes } = await setUp({ deleteFolder: call });
    const read = () => [...changes.deletingFolderIds.value];

    const first = changes.deleteFolder('bugs');
    const second = changes.deleteFolder('squad');
    const both = read();
    answers[0]?.reject(new Error('locked'));
    await first;
    const one = read();
    answers[1]?.resolve(null);
    await second;

    expect({ both, one, none: read() }).toEqual({ both: ['bugs', 'squad'], one: ['squad'], none: [] });
  });
});
