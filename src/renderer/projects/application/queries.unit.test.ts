import { QueryClient } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { savedThemesQuery } from '#renderer/code-viewer-themes/index.ts';
import { settingsQuery } from '#renderer/settings/index.ts';
import type { AppState, InvokeApi } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateCodeViewerTheme } from '#test-support/generators/code-viewer-theme.ts';
import { generateProjectDraft } from '#test-support/generators/project-draft.ts';
import { generateProjectFolder } from '#test-support/generators/project-folder.ts';
import { generateProject, generateProjectTypeLabels } from '#test-support/generators/project.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import {
  type ProjectData,
  connectProjects,
  createFolder,
  createProject,
  deleteFolder,
  deleteProject,
  devaimFileQuery,
  findDevaimFile,
  foldersQuery,
  loadApp,
  markDevaimFilesStale,
  moveProject,
  projectActivitiesQuery,
  projectTypesQuery,
  projectsQuery,
  readDevaimFile,
  removeTrackedBranch,
  updateFolder,
  updateProject,
  wasProjectDeleted,
  writeDevaimFile,
} from './queries.ts';

const PROJECT_TYPES = generateProjectTypeLabels();

function generateAppState(overrides: Partial<AppState> = {}): AppState {
  return {
    settings: generateSettings(),
    projects: [generateProject(), generateProject()],
    folders: [generateProjectFolder()],
    projectTypes: PROJECT_TYPES,
    savedCodeViewerThemes: [generateCodeViewerTheme()],
    ...overrides,
  };
}

async function setUpProjects(calls: Partial<InvokeApi> = {}, state: AppState = generateAppState()) {
  const devaim = createFakeDevaim({
    loadApp: () => Promise.resolve(state),
    fetchSettings: () => Promise.resolve(state.settings),
    ...calls,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const data = { queryClient, projects: devaim, settings: devaim };
  const disconnect = connectProjects(data);
  await loadApp(data);
  return {
    devaim,
    queryClient,
    data,
    state,
    disconnect,
    readProjects: () => queryClient.getQueryData(projectsQuery(devaim).queryKey),
    readFolders: () => queryClient.getQueryData(foldersQuery(devaim).queryKey),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the data the window starts with', () => {
  it('holds the settings, the projects, the folders and the project types of loadApp, and reads none of them again', async () => {
    const { devaim, queryClient, state } = await setUpProjects();

    const read = {
      settings: queryClient.getQueryData(settingsQuery(devaim).queryKey),
      projects: await queryClient.query(projectsQuery(devaim)),
      folders: await queryClient.query(foldersQuery(devaim)),
      projectTypes: await queryClient.query(projectTypesQuery(devaim)),
      savedCodeViewerThemes: queryClient.getQueryData(savedThemesQuery(devaim).queryKey),
    };

    expect(read).toEqual(state);
    expect(devaim.loadApp).toHaveBeenCalledTimes(1);
    for (const method of ['fetchSettings', 'listProjects', 'listFolders', 'fetchProjectTypes'] as const) {
      expect(devaim[method]).not.toHaveBeenCalled();
    }
  });

  it('keeps them for as long as the window lives, even when no screen reads them', async () => {
    vi.useFakeTimers();
    const { readProjects, readFolders, state } = await setUpProjects();

    vi.advanceTimersByTime(24 * 60 * 60 * 1000);

    expect({ projects: readProjects(), folders: readFolders() }).toEqual({ projects: state.projects, folders: state.folders });
  });
});

describe('projectUpdated', () => {
  it('replaces the project in its place, and puts a project the list does not have first', async () => {
    const [first, second] = [generateProject(), generateProject()];
    const { devaim, readProjects } = await setUpProjects({}, generateAppState({ projects: [first, second] }));
    const updated = { ...second, status: 'setup-failed' as const };
    const sent = generateProject();

    devaim.emit('projectUpdated', updated);
    devaim.emit('projectUpdated', sent);

    expect(readProjects()).toEqual([sent, first, updated]);
  });

  it('makes no list of a project sent before the window has loaded its projects', () => {
    const devaim = createFakeDevaim();
    const queryClient = new QueryClient();
    connectProjects({ queryClient, projects: devaim });

    devaim.emit('projectUpdated', generateProject());

    expect(queryClient.getQueryData(projectsQuery(devaim).queryKey)).toBeUndefined();
  });

  it('stops once disconnected, as devaimFileChanged does', async () => {
    const { devaim, disconnect } = await setUpProjects();

    disconnect();

    expect([devaim.countListeners('projectUpdated'), devaim.countListeners('devaimFileChanged')]).toEqual([0, 0]);
  });
});

describe('projectActivityChanged', () => {
  const WORKING = { kind: 'working', since: null, reviewId: null } as const;
  const IDLE = { kind: 'idle', lastTurn: null } as const;

  it('changes what the agents of its project do, once the window has read it, which it does once', async () => {
    const { devaim, queryClient } = await setUpProjects({ fetchProjectActivities: () => Promise.resolve({ one: WORKING, two: WORKING }) });
    await queryClient.query(projectActivitiesQuery(devaim));

    devaim.emit('projectActivityChanged', { projectId: 'two', activity: IDLE });
    devaim.emit('projectActivityChanged', { projectId: 'created-since', activity: WORKING });

    expect(await queryClient.query(projectActivitiesQuery(devaim))).toEqual({ one: WORKING, two: IDLE, 'created-since': WORKING });
    expect(devaim.fetchProjectActivities).toHaveBeenCalledTimes(1);
  });

  it('says nothing of the other projects before the window has read them, and stops once disconnected', async () => {
    const { devaim, queryClient, disconnect } = await setUpProjects();

    devaim.emit('projectActivityChanged', { projectId: 'one', activity: WORKING });
    disconnect();

    expect(queryClient.getQueryData(projectActivitiesQuery(devaim).queryKey)).toBeUndefined();
    expect(devaim.countListeners('projectActivityChanged')).toBe(0);
  });
});

describe('the changes of a project', () => {
  it('puts a created project first, and keeps the copy an event brought while it was created, which is newer', async () => {
    const known = generateProject();
    const created = generateProject({ status: 'setting-up' });
    const sentSince = { ...created, status: 'ready' as const };
    const draft = generateProjectDraft();
    const { devaim, data, readProjects } = await setUpProjects(
      {
        createProject: () => {
          devaim.emit('projectUpdated', sentSince);
          return Promise.resolve(created);
        },
      },
      generateAppState({ projects: [known] }),
    );

    const returned = await createProject(data, draft);

    expect(returned).toBe(created);
    expect(devaim.createProject).toHaveBeenCalledWith(draft);
    expect(readProjects()).toEqual([sentSince, known]);
  });

  it('brings the model and the effort of a created project, which are the default ones from then on', async () => {
    const settings = generateSettings({ defaultModel: 'openai/gpt-5', defaultVariant: 'high' });
    const { devaim, queryClient, data } = await setUpProjects({
      createProject: () => Promise.resolve(generateProject()),
      fetchSettings: () => Promise.resolve(settings),
    });

    await createProject(data, generateProjectDraft());

    expect(queryClient.getQueryData(settingsQuery(devaim).queryKey)).toEqual(settings);
  });

  it('creates a project even when the settings cannot be read again, and marks them stale instead', async () => {
    const created = generateProject();
    const { devaim, queryClient, data } = await setUpProjects({
      createProject: () => Promise.resolve(created),
      fetchSettings: () => Promise.reject(new Error('EACCES')),
    });

    const returned = await createProject(data, generateProjectDraft());

    expect({ returned, isStale: queryClient.getQueryState(settingsQuery(devaim).queryKey)?.isInvalidated }).toEqual({
      returned: created,
      isStale: true,
    });
  });

  it('leaves the settings alone when a project cannot be created', async () => {
    const { devaim, data } = await setUpProjects({ createProject: () => Promise.reject(new Error('ENOENT')) });

    await expect(createProject(data, generateProjectDraft())).rejects.toThrow('ENOENT');

    expect(devaim.fetchSettings).not.toHaveBeenCalled();
  });

  const project = generateProject();
  const changed = { ...project, folderId: 'folder-1', isAutoMode: true };
  it.each([
    {
      change: 'updateProject',
      calls: { updateProject: () => Promise.resolve(changed) },
      run: (data: ProjectData) => updateProject(data, project.id, { isAutoMode: true }),
      expectedCall: ['updateProject', project.id, { isAutoMode: true }],
    },
    {
      change: 'moveProject',
      calls: {
        moveProject: () =>
          Promise.resolve({ project: changed, cleanup: { status: 'deleted' as const, worktreePath: '/old', branch: 'old', reason: null } }),
      },
      run: (data: ProjectData) => moveProject(data, project.id, { repositoryId: 'repository-2', branch: 'dev-2' }),
      expectedCall: ['moveProject', project.id, { repositoryId: 'repository-2', branch: 'dev-2' }],
    },
    {
      change: 'removeTrackedBranch',
      calls: { removeTrackedBranch: () => Promise.resolve(changed) },
      run: (data: ProjectData) => removeTrackedBranch(data, project.id, '/worktrees/extra'),
      expectedCall: ['removeTrackedBranch', project.id, '/worktrees/extra'],
    },
  ] as const)('writes the project that $change returns, in its place', async ({ calls, run, expectedCall }) => {
    const other = generateProject();
    const { devaim, data, readProjects } = await setUpProjects(calls, generateAppState({ projects: [project, other] }));
    const [method, ...args] = expectedCall;

    await run(data);

    expect(devaim[method]).toHaveBeenCalledWith(...args);
    expect(readProjects()).toEqual([changed, other]);
  });

  it('removes a deleted project, and no later event brings it back', async () => {
    const [kept, deleted] = [generateProject(), generateProject()];
    const { devaim, queryClient, data, readProjects } = await setUpProjects(
      { deleteProject: () => Promise.resolve(true) },
      generateAppState({ projects: [kept, deleted] }),
    );

    const isDeleted = await deleteProject(data, deleted.id);
    devaim.emit('projectUpdated', { ...deleted, agentSessionId: null });

    expect(isDeleted).toBe(true);
    expect(readProjects()).toEqual([kept]);
    expect(wasProjectDeleted(queryClient, deleted.id)).toBe(true);
    expect(wasProjectDeleted(queryClient, kept.id)).toBe(false);
  });

  it('keeps a project the user chose not to delete', async () => {
    const project = generateProject();
    const { data, queryClient, readProjects } = await setUpProjects(
      { deleteProject: () => Promise.resolve(false) },
      generateAppState({ projects: [project] }),
    );

    await deleteProject(data, project.id);

    expect(readProjects()).toEqual([project]);
    expect(wasProjectDeleted(queryClient, project.id)).toBe(false);
  });

  it('keeps the projects when a change fails', async () => {
    const project = generateProject();
    const { data, readProjects } = await setUpProjects(
      { updateProject: () => Promise.reject(new Error('locked')) },
      generateAppState({ projects: [project] }),
    );

    await expect(updateProject(data, project.id, { isAutoMode: true })).rejects.toThrow('locked');

    expect(readProjects()).toEqual([project]);
  });
});

describe('the changes of a folder', () => {
  it('adds a created folder last, and replaces a changed one in its place', async () => {
    const [first, second] = [generateProjectFolder(), generateProjectFolder()];
    const created = generateProjectFolder({ parentId: first.id });
    const renamed = { ...first, name: 'Renamed' };
    const { devaim, data, readFolders } = await setUpProjects(
      { createFolder: () => Promise.resolve(created), updateFolder: () => Promise.resolve(renamed) },
      generateAppState({ folders: [first, second] }),
    );

    await createFolder(data, { name: created.name, parentId: first.id });
    await updateFolder(data, first.id, { name: 'Renamed' });

    expect(devaim.createFolder).toHaveBeenCalledWith({ name: created.name, parentId: first.id });
    expect(devaim.updateFolder).toHaveBeenCalledWith(first.id, { name: 'Renamed' });
    expect(readFolders()).toEqual([renamed, second, created]);
  });

  it('writes what remains after a folder is deleted, and never brings back the projects that went with it', async () => {
    const [outside, inside, alsoInside] = [generateProject(), generateProject(), generateProject()];
    const [kept, deletedFolder] = [generateProjectFolder(), generateProjectFolder()];
    const deletion = { projects: [outside], folders: [kept], failures: [] };
    const { devaim, queryClient, data, readProjects, readFolders } = await setUpProjects(
      { deleteFolder: () => Promise.resolve(deletion) },
      generateAppState({ projects: [inside, outside, alsoInside], folders: [kept, deletedFolder] }),
    );

    const result = await deleteFolder(data, deletedFolder.id);
    devaim.emit('projectUpdated', inside);

    expect(devaim.deleteFolder).toHaveBeenCalledWith(deletedFolder.id);
    expect(result).toEqual(deletion);
    expect({ projects: readProjects(), folders: readFolders() }).toEqual({ projects: [outside], folders: [kept] });
    expect(wasProjectDeleted(queryClient, alsoInside.id)).toBe(true);
  });

  it('changes nothing when the user cancels the deletion of a folder', async () => {
    const folder = generateProjectFolder();
    const { data, readProjects, readFolders, state } = await setUpProjects(
      { deleteFolder: () => Promise.resolve(null) },
      generateAppState({ folders: [folder] }),
    );

    const result = await deleteFolder(data, folder.id);

    expect(result).toBeNull();
    expect({ projects: readProjects(), folders: readFolders() }).toEqual({ projects: state.projects, folders: state.folders });
  });
});

describe('the files of the .devaim folder', () => {
  it('reads a file each time it is asked for', async () => {
    const readDevaimFile = vi.fn<InvokeApi['readDevaimFile']>().mockResolvedValueOnce('# First').mockResolvedValueOnce('# Second');
    const { devaim, queryClient } = await setUpProjects({ readDevaimFile });
    const query = devaimFileQuery(devaim, 'project-1', 'issue.md');

    const read = [await queryClient.query(query), await queryClient.query(query)];

    expect(read).toEqual(['# First', '# Second']);
    expect(readDevaimFile).toHaveBeenCalledWith('project-1', 'issue.md');
  });

  it('reads a file for each call, even while an earlier read is still running, and writes what it reads', async () => {
    const readDevaimFileCall = vi
      .fn<InvokeApi['readDevaimFile']>()
      .mockResolvedValueOnce('# Before the save')
      .mockResolvedValueOnce('# Saved');
    const { devaim, queryClient, data } = await setUpProjects({ readDevaimFile: readDevaimFileCall });

    const read = await Promise.all([readDevaimFile(data, 'project-1', 'issue.md'), readDevaimFile(data, 'project-1', 'issue.md')]);

    expect(read).toEqual(['# Before the save', '# Saved']);
    expect(readDevaimFileCall).toHaveBeenCalledTimes(2);
    expect(queryClient.getQueryData(devaimFileQuery(devaim, 'project-1', 'issue.md').queryKey)).toBe('# Saved');
  });

  it('writes the content devaimFileChanged carries to its file, and only to it', async () => {
    const { devaim, queryClient } = await setUpProjects();

    devaim.emit('devaimFileChanged', { projectId: 'project-1', fileName: 'issue.md', content: '# Changed' });
    devaim.emit('devaimFileChanged', { projectId: 'project-2', fileName: 'issue.md', content: null });

    expect(queryClient.getQueryData(devaimFileQuery(devaim, 'project-1', 'issue.md').queryKey)).toBe('# Changed');
    expect(queryClient.getQueryData(devaimFileQuery(devaim, 'project-2', 'issue.md').queryKey)).toBeNull();
    expect(queryClient.getQueryData(devaimFileQuery(devaim, 'project-1', 'decisions.md').queryKey)).toBeUndefined();
  });

  it('writes the content it saves, once saved', async () => {
    const { devaim, queryClient, data } = await setUpProjects({ writeDevaimFile: () => Promise.resolve() });

    await writeDevaimFile(data, 'project-1', 'investigation.md', '# Notes');

    expect(devaim.writeDevaimFile).toHaveBeenCalledWith('project-1', 'investigation.md', '# Notes');
    expect(queryClient.getQueryData(devaimFileQuery(devaim, 'project-1', 'investigation.md').queryKey)).toBe('# Notes');
  });

  it('tells the project and the file of a key of a file, and of no other key', () => {
    const devaim = createFakeDevaim();

    const found = [
      devaimFileQuery(devaim, 'project-1', 'reviews/functional-review.md').queryKey,
      projectsQuery(devaim).queryKey,
      ['projects', 'devaim-file', 'project-1'],
      ['projects', 'devaim-file', 'project-1', 'issue.md', 'more'],
      ['projects', 'list', 'project-1', 'issue.md'],
      ['agents', 'devaim-file', 'project-1', 'issue.md'],
    ].map(findDevaimFile);

    expect(found).toEqual([{ projectId: 'project-1', fileName: 'reviews/functional-review.md' }, null, null, null, null, null]);
  });

  it('marks stale the files of a project that a change of another context rewrites, and no other', async () => {
    const { devaim, queryClient } = await setUpProjects();
    const files = [
      ['project-1', 'confluence/pages/101.md'],
      ['project-1', 'confluence/pages/102.md'],
      ['project-1', 'issue.md'],
      ['project-2', 'confluence/pages/101.md'],
    ] as const;
    for (const [projectId, fileName] of files) queryClient.setQueryData(devaimFileQuery(devaim, projectId, fileName).queryKey, '# Page');

    await markDevaimFilesStale(queryClient, 'project-1', (fileName) => fileName.startsWith('confluence/pages/'));

    expect(
      files.map(([projectId, fileName]) => queryClient.getQueryState(devaimFileQuery(devaim, projectId, fileName).queryKey)?.isInvalidated),
    ).toEqual([true, true, false, false]);
    expect(queryClient.getQueryState(projectsQuery(devaim).queryKey)?.isInvalidated).toBe(false);
  });

  it('keeps a file marked stale when it was read for the first time as another context rewrote it, and no other', async () => {
    const { call: readDevaimFile, answers } = answerWhenTold<[string, string], string | null>();
    const { devaim, queryClient } = await setUpProjects({ readDevaimFile });
    const queries = ['confluence/pages/101.md', 'issue.md'].map((fileName) => devaimFileQuery(devaim, 'project-1', fileName));
    const firstReads = queries.map((query) => queryClient.query(query));

    const onMarked = vi.fn();
    const marked = markDevaimFilesStale(queryClient, 'project-1', (fileName) => fileName.startsWith('confluence/pages/')).then(onMarked);
    await new Promise((resolve) => setTimeout(resolve));
    const isMarkedBeforeRead = onMarked.mock.calls.length > 0;
    for (const answer of answers) answer.resolve('# Before the change');
    await Promise.all([marked, ...firstReads]);

    expect({
      isMarkedBeforeRead,
      stale: queries.map(({ queryKey }) => queryClient.getQueryState(queryKey)?.isInvalidated),
    }).toEqual({ isMarkedBeforeRead: false, stale: [true, false] });
  });

  it('keeps the content when saving fails', async () => {
    const { devaim, queryClient, data } = await setUpProjects({ writeDevaimFile: () => Promise.reject(new Error('read-only')) });

    await expect(writeDevaimFile(data, 'project-1', 'investigation.md', '# Notes')).rejects.toThrow('read-only');

    expect(queryClient.getQueryData(devaimFileQuery(devaim, 'project-1', 'investigation.md').queryKey)).toBeUndefined();
  });
});
