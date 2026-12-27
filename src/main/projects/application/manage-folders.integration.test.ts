import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createGitCli } from '#main/integrations/git-cli.ts';
import type { Project, ProjectFolder, ScheduledTask } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import {
  createClosedConversations,
  createRecordingWatcher,
  createScriptedConfirmation,
  createTestCollection,
  createTestSettings,
} from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { itParam } from '#test-support/it-param.ts';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { createFolder, deleteFolder, listFolders, updateFolder } from './manage-folders.ts';

type FolderDeletionSetup = ReturnType<typeof setUpFolderDeletion>;

function setUpFolders() {
  const root = createTemporaryDirectory();
  return { folders: createTestCollection<ProjectFolder>(root, 'folder') };
}

function setUpFolderDeletion(confirmationAnswers: boolean[] = []) {
  const root = createTemporaryDirectory();
  const { repoPath, worktreeDir } = createDemoRepository(root);
  const git = createGitCli();
  const events: string[] = [];
  return {
    repoPath,
    worktreeDir,
    events,
    dependencies: {
      settings: createTestSettings(root, { repoPath, worktreeDir, baseBranch: 'dev' }),
      folders: createTestCollection<ProjectFolder>(root, 'folder'),
      projects: createTestCollection<Project>(root, 'project'),
      confirmation: createScriptedConfirmation(confirmationAnswers),
      devaimWatcher: createRecordingWatcher(),
      terminals: {
        async stopWithPrefix(prefix: string): Promise<void> {
          events.push(`stop ${prefix}`);
        },
      },
      openConversations: createClosedConversations(),
      tasks: createTestCollection<ScheduledTask>(root, 'task'),
      taskProcesses: {
        async stop(taskId: string): Promise<void> {
          await setImmediate();
          events.push(`stop run ${taskId}`);
        },
      },
      worktrees: {
        ...git,
        async deleteWorktree(request: Parameters<typeof git.deleteWorktree>[0]): Promise<void> {
          events.push(`delete ${request.worktreePath}`);
          await git.deleteWorktree(request);
        },
      },
    },
  };
}

function addFolderTree(setup: FolderDeletionSetup) {
  const { dependencies } = setup;
  const paths = createFolder(dependencies, { name: 'Boards squad', parentId: null });
  const bugs = createFolder(dependencies, { name: 'Bugs', parentId: paths.id });
  const archive = createFolder(dependencies, { name: 'Archive', parentId: bugs.id });
  const otherFolder = createFolder(dependencies, { name: 'Done', parentId: null });
  return {
    paths,
    bugs,
    archive,
    otherFolder,
    boardsProjects: [addProject(setup, paths.id), addProject(setup, paths.id)],
    bugProject: addProject(setup, bugs.id),
    outsideProject: addProject(setup, null),
  };
}

function addProject(
  { dependencies, repoPath, worktreeDir }: FolderDeletionSetup,
  folderId: string | null,
  { title }: { title?: string } = {},
): Project {
  const generatedProject = generateProject({ folderId });
  const project = {
    ...generatedProject,
    issue: { ...generatedProject.issue, title: title ?? generatedProject.issue.title },
    worktreePath: path.join(worktreeDir, generatedProject.branch),
  };
  runGit(repoPath, 'worktree', 'add', '-q', '-b', project.branch, project.worktreePath, 'dev');
  dependencies.projects.insert(project);
  dependencies.devaimWatcher.watch(project);
  return project;
}

function addUncommittedChanges(project: Project, count: number): void {
  for (let index = 1; index <= count; index++) fs.writeFileSync(path.join(project.worktreePath, `draft-${index}.md`), 'draft\n');
}

function listLostChangeLines(setup: FolderDeletionSetup): string[] {
  const lostChanges = setup.dependencies.confirmation.requests[0]?.details?.at(-1);
  return lostChanges ? createTextRenderer('en')(lostChanges).split('\n') : [];
}

describe('listFolders', () => {
  it('lists the saved folders, the subfolders with them', () => {
    const dependencies = setUpFolders();
    const parent = createFolder(dependencies, { name: 'Boards', parentId: null });
    const child = createFolder(dependencies, { name: 'Reminders', parentId: parent.id });

    const listed = listFolders(dependencies);

    assert.deepEqual(listed, [child, parent]);
  });
});

describe('createFolder', () => {
  it('creates a folder inside another one', () => {
    const dependencies = setUpFolders();
    const parent = createFolder(dependencies, { name: 'Boards', parentId: null });

    const child = createFolder(dependencies, { name: ' Reminders ', parentId: parent.id });

    assert.equal(child.name, 'Reminders');
    assert.deepEqual(dependencies.folders.fetchAll(), [child, parent]);
  });

  it('refuses a parent that does not exist', () => {
    const dependencies = setUpFolders();

    const act = () => createFolder(dependencies, { name: 'Boards', parentId: 'missing-folder' });

    assert.throws(act, /No folder with id missing-folder/);
  });
});

describe('updateFolder', () => {
  it('renames a folder and keeps its place', () => {
    const dependencies = setUpFolders();
    const parent = createFolder(dependencies, { name: 'Boards', parentId: null });
    const folder = createFolder(dependencies, { name: 'Reminders', parentId: parent.id });

    const renamedFolder = updateFolder(dependencies, folder.id, { name: 'Weekly reminders' });

    assert.deepEqual(renamedFolder, { ...folder, name: 'Weekly reminders' });
  });

  it('refuses to move a folder into its own subfolder', () => {
    const dependencies = setUpFolders();
    const parent = createFolder(dependencies, { name: 'Boards', parentId: null });
    const child = createFolder(dependencies, { name: 'Reminders', parentId: parent.id });

    const act = () => updateFolder(dependencies, parent.id, { parentId: child.id });

    assert.throws(act, (error: unknown) => error instanceof UserFacingError);
    assert.equal(dependencies.folders.fetch(parent.id).parentId, null);
  });
});

describe('deleteFolder', () => {
  it('deletes every project inside as Delete project does: worktree folder deleted, branch kept', async () => {
    const setup = setUpFolderDeletion([true]);
    const { paths, boardsProjects, bugProject, outsideProject } = addFolderTree(setup);
    const projectsInside = [...boardsProjects, bugProject];

    await deleteFolder(setup.dependencies, paths.id);

    assert.deepEqual(
      projectsInside.map((project) => fs.existsSync(project.worktreePath)),
      [false, false, false],
    );
    assert.deepEqual(
      projectsInside.map((project) => runGit(setup.repoPath, 'branch', '--list', project.branch).trim()),
      projectsInside.map((project) => project.branch),
    );
    assert.deepEqual([...setup.dependencies.devaimWatcher.watchedProjectIds], [outsideProject.id]);
  });

  it('deletes the subfolders and the folder, and keeps what is outside', async () => {
    const setup = setUpFolderDeletion([true]);
    const { paths, otherFolder, outsideProject } = addFolderTree(setup);

    const deletion = await deleteFolder(setup.dependencies, paths.id);

    assert.deepEqual(deletion, { projects: [outsideProject], folders: [otherFolder], failures: [] });
    assert.deepEqual(setup.dependencies.folders.fetchAll(), [otherFolder]);
    assert.deepEqual(setup.dependencies.projects.fetchAll(), [outsideProject]);
  });

  it('stops the agent, the terminals and the reviews of every project inside before it deletes a worktree', async () => {
    const setup = setUpFolderDeletion([true]);
    const { paths, boardsProjects, bugProject } = addFolderTree(setup);

    await deleteFolder(setup.dependencies, paths.id);

    const projectIds = [...boardsProjects, bugProject].map(({ id }) => id).sort();
    assert.deepEqual(
      setup.events.slice(0, 3).sort(),
      projectIds.map((id) => `stop ${id}:`),
    );
    assert.deepEqual(setup.dependencies.openConversations.endedProjectIds.sort(), projectIds);
  });

  it('stops the scheduled runs of the projects inside, and only those, before it deletes a worktree', async () => {
    const setup = setUpFolderDeletion([true]);
    const { paths, bugProject, outsideProject } = addFolderTree(setup);
    const bugTask = generateScheduledTask({ projectId: bugProject.id });
    setup.dependencies.tasks.insert(bugTask);
    setup.dependencies.tasks.insert(generateScheduledTask({ projectId: outsideProject.id }));
    setup.dependencies.tasks.insert(generateScheduledTask({ projectId: null }));

    await deleteFolder(setup.dependencies, paths.id);

    const eventsBeforeDeletion = setup.events.slice(
      0,
      setup.events.findIndex((event) => event.startsWith('delete ')),
    );
    assert.deepEqual(
      eventsBeforeDeletion.filter((event) => event.startsWith('stop run ')),
      [`stop run ${bugTask.id}`],
    );
  });

  it('deletes the projects of the deepest subfolders first', async () => {
    const setup = setUpFolderDeletion([true]);
    const { paths, bugProject } = addFolderTree(setup);

    await deleteFolder(setup.dependencies, paths.id);

    const deletedPaths = setup.events.filter((event) => event.startsWith('delete ')).map((event) => event.slice('delete '.length));
    assert.equal(deletedPaths[0], bugProject.worktreePath);
    assert.equal(deletedPaths.length, 3);
  });

  it('names the folder, counts the projects and subfolders inside, and lists the projects whose changes are lost', async () => {
    const setup = setUpFolderDeletion([false]);
    const { paths, boardsProjects, bugProject } = addFolderTree(setup);
    const [firstBoardsProject] = boardsProjects as [Project, Project];
    addUncommittedChanges(bugProject, 2);
    addUncommittedChanges(firstBoardsProject, 1);

    await deleteFolder(setup.dependencies, paths.id);

    assert.deepEqual(setup.dependencies.confirmation.requests, [
      {
        message: { key: 'projects.deleteFolder.confirmWithContent', params: { name: 'Boards squad' } },
        details: [
          {
            key: 'projects.deleteFolder.deletesProjects',
            params: { count: 3 },
          },
          { key: 'projects.deleteFolder.alsoDeletesSubfolders', params: { count: 2 } },
          { key: 'projects.deleteFolder.uncommittedProjects', params: {} },
          {
            items: [
              { key: 'projects.deleteFolder.projectChanges', params: { title: bugProject.issue.title, count: 2 } },
              { key: 'projects.deleteFolder.projectChange', params: { title: firstBoardsProject.issue.title } },
            ],
            separator: '\n',
          },
        ],
        confirmLabel: { key: 'projects.deleteFolder.deleteAndLose', params: {} },
      },
    ]);
  });

  itParam(
    'lists 10 projects whose changes are lost, then ${value.label}',
    [
      { label: 'one more', projectCount: 11, expectedLastLine: '… and 1 more project' },
      { label: 'how many more', projectCount: 12, expectedLastLine: '… and 2 more projects' },
    ],
    async ({ projectCount, expectedLastLine }) => {
      const setup = setUpFolderDeletion([false]);
      const paths = createFolder(setup.dependencies, { name: 'Boards squad', parentId: null });
      for (let index = 0; index < projectCount; index++) addUncommittedChanges(addProject(setup, paths.id), 1);

      await deleteFolder(setup.dependencies, paths.id);

      const listedLines = listLostChangeLines(setup);
      assert.equal(listedLines.length, 11);
      assert.equal(listedLines.at(-1), expectedLastLine);
    },
  );

  it('adds the branch to the titles that two projects share in the list of lost changes', async () => {
    const setup = setUpFolderDeletion([false]);
    const paths = createFolder(setup.dependencies, { name: 'Boards squad', parentId: null });
    const [firstProject, secondProject] = [1, 2].map(() => addProject(setup, paths.id, { title: 'CSV import' })) as [Project, Project];
    const otherProject = addProject(setup, paths.id, { title: 'Bulk archive' });
    for (const project of [firstProject, secondProject, otherProject]) addUncommittedChanges(project, 1);

    await deleteFolder(setup.dependencies, paths.id);

    assert.deepEqual(
      listLostChangeLines(setup).sort(),
      [
        'Bulk archive (1 change)',
        `CSV import · ${firstProject.branch} (1 change)`,
        `CSV import · ${secondProject.branch} (1 change)`,
      ].sort(),
    );
  });

  it('adds the branch to the title of a project it could not delete when another project inside shares it', async () => {
    const setup = setUpFolderDeletion([true]);
    const paths = createFolder(setup.dependencies, { name: 'Boards squad', parentId: null });
    const [lockedProject] = [1, 2].map(() => addProject(setup, paths.id, { title: 'CSV import' })) as [Project, Project];
    runGit(setup.repoPath, 'worktree', 'lock', lockedProject.worktreePath);

    const deletion = await deleteFolder(setup.dependencies, paths.id);

    assert.deepEqual(
      deletion?.failures.map(({ name }) => name),
      [`CSV import · ${lockedProject.branch}`],
    );
  });

  it('uses the singular for one project, one subfolder and one project whose changes are lost', async () => {
    const setup = setUpFolderDeletion([false]);
    const paths = createFolder(setup.dependencies, { name: 'Boards squad', parentId: null });
    const bugs = createFolder(setup.dependencies, { name: 'Bugs', parentId: paths.id });
    const project = addProject(setup, bugs.id);
    addUncommittedChanges(project, 1);

    await deleteFolder(setup.dependencies, paths.id);

    assert.deepEqual(setup.dependencies.confirmation.requests[0]?.details, [
      { key: 'projects.deleteFolder.deletesProject', params: {} },
      { key: 'projects.deleteFolder.alsoDeletesSubfolder', params: {} },
      { key: 'projects.deleteFolder.uncommittedProject', params: {} },
      { items: [{ key: 'projects.deleteFolder.projectChange', params: { title: project.issue.title } }], separator: '\n' },
    ]);
  });

  itParam(
    'counts ${value.label} with no project as what it deletes',
    [
      { label: 'one empty subfolder', subfolderCount: 1, expected: { key: 'projects.deleteFolder.deletesSubfolder', params: {} } },
      { label: 'empty subfolders', subfolderCount: 2, expected: { key: 'projects.deleteFolder.deletesSubfolders', params: { count: 2 } } },
    ],
    async ({ subfolderCount, expected }) => {
      const setup = setUpFolderDeletion([false]);
      const paths = createFolder(setup.dependencies, { name: 'Boards squad', parentId: null });
      for (let index = 1; index <= subfolderCount; index++) createFolder(setup.dependencies, { name: `Bugs ${index}`, parentId: paths.id });

      await deleteFolder(setup.dependencies, paths.id);

      assert.deepEqual(setup.dependencies.confirmation.requests[0]?.details, [expected]);
    },
  );

  it('deletes the worktrees whose uncommitted changes the user agreed to lose', async () => {
    const setup = setUpFolderDeletion([true]);
    const { paths, bugProject, outsideProject } = addFolderTree(setup);
    addUncommittedChanges(bugProject, 2);

    await deleteFolder(setup.dependencies, paths.id);

    assert.equal(fs.existsSync(bugProject.worktreePath), false);
    assert.deepEqual(setup.dependencies.projects.fetchAll(), [outsideProject]);
  });

  it('keeps a project whose worktree changed after the confirmation, and reports it', async () => {
    const setup = setUpFolderDeletion([true]);
    const { paths, bugProject, outsideProject } = addFolderTree(setup);
    setup.dependencies.terminals = {
      async stopWithPrefix(prefix: string): Promise<void> {
        if (prefix === `${bugProject.id}:`) addUncommittedChanges(bugProject, 1);
      },
    };

    const deletion = await deleteFolder(setup.dependencies, paths.id);

    assert.deepEqual(
      deletion?.failures.map(({ projectId, explanation }) => ({ projectId, explanation })),
      [
        {
          projectId: bugProject.id,
          explanation: { key: 'projects.deleteFolder.changedAfterConfirm', params: {} },
        },
      ],
    );
    assert.equal(fs.existsSync(path.join(bugProject.worktreePath, 'draft-1.md')), true);
    assert.deepEqual(setup.dependencies.projects.fetchAll(), [outsideProject, bugProject]);
  });

  it('warns and deletes projects whose folders are no longer git worktrees', async () => {
    const setup = setUpFolderDeletion([true]);
    const { paths, boardsProjects, bugProject, outsideProject, otherFolder } = addFolderTree(setup);
    const [firstBoardsProject] = boardsProjects as [Project, Project];
    fs.rmSync(path.join(setup.repoPath, '.git', 'worktrees', path.basename(bugProject.worktreePath)), { recursive: true, force: true });
    fs.rmSync(path.join(firstBoardsProject.worktreePath, '.git'));

    const deletion = await deleteFolder(setup.dependencies, paths.id);

    assert.equal(setup.dependencies.confirmation.requests[0]?.confirmLabel?.key, 'projects.deleteFolder.deleteAnyway');
    assert.ok(
      setup.dependencies.confirmation.requests[0]?.details?.some(
        (detail) => 'key' in detail && detail.key === 'projects.deleteFolder.untrackedProjects',
      ),
    );
    assert.deepEqual(deletion, { projects: [outsideProject], folders: [otherFolder], failures: [] });
    assert.equal(fs.existsSync(bugProject.worktreePath), false);
    assert.equal(fs.existsSync(firstBoardsProject.worktreePath), false);
  });

  it('deletes the other projects when a project folder cannot be removed, and reports the git error and blocking file', async () => {
    const setup = setUpFolderDeletion([true]);
    const { paths, boardsProjects, bugProject, outsideProject } = addFolderTree(setup);
    const blockedDir = path.join(bugProject.worktreePath, 'src');
    const blockedFile = path.join(blockedDir, 'invite.ts');
    fs.chmodSync(blockedDir, 0o555);
    try {
      const deletion = await deleteFolder(setup.dependencies, paths.id);

      assert.deepEqual(
        deletion?.failures.map(({ projectId, explanation }) => ({ projectId, explanation })),
        [{ projectId: bugProject.id, explanation: null }],
      );
      assert.equal(deletion?.failures[0]?.error.key, 'errors.git.worktreeRemovalBlocked');
      assert.match(String(deletion?.failures[0]?.error.params.gitError), /failed to delete/i);
      assert.equal(deletion?.failures[0]?.error.params.file, blockedFile);
      assert.deepEqual(
        boardsProjects.map((project) => fs.existsSync(project.worktreePath)),
        [false, false],
      );
      assert.deepEqual(setup.dependencies.projects.fetchAll(), [outsideProject, bugProject]);
    } finally {
      if (fs.existsSync(blockedDir)) fs.chmodSync(blockedDir, 0o755);
    }
  });

  it('deletes nothing when the user cancels', async () => {
    const setup = setUpFolderDeletion([false]);
    const { paths, boardsProjects, bugProject } = addFolderTree(setup);
    const foldersBefore = setup.dependencies.folders.fetchAll();
    const projectsBefore = setup.dependencies.projects.fetchAll();

    const deletion = await deleteFolder(setup.dependencies, paths.id);

    assert.equal(deletion, null);
    assert.deepEqual(setup.dependencies.folders.fetchAll(), foldersBefore);
    assert.deepEqual(setup.dependencies.projects.fetchAll(), projectsBefore);
    assert.deepEqual(
      [...boardsProjects, bugProject].map((project) => fs.existsSync(project.worktreePath)),
      [true, true, true],
    );
    assert.deepEqual(setup.events, []);
  });

  it('deletes the other projects, keeps the folders that hold the one it could not delete, and says why', async () => {
    const setup = setUpFolderDeletion([true]);
    const { paths, bugs, boardsProjects, bugProject, outsideProject, otherFolder } = addFolderTree(setup);
    runGit(setup.repoPath, 'worktree', 'lock', '--reason', 'on a USB drive', bugProject.worktreePath);

    const deletion = await deleteFolder(setup.dependencies, paths.id);

    assert.deepEqual(
      deletion?.failures.map(({ projectId, name, explanation }) => ({ projectId, name, explanation })),
      [
        {
          projectId: bugProject.id,
          name: bugProject.issue.title,
          explanation: {
            key: 'projects.deleteFolder.lockedWithReason',
            params: { reason: 'on a USB drive', folder: bugProject.worktreePath },
          },
        },
      ],
    );
    assert.match(String(deletion?.failures[0]?.error.params.message), /cannot remove a locked working tree, lock reason: on a USB drive/);
    assert.deepEqual(setup.dependencies.projects.fetchAll(), [outsideProject, bugProject]);
    assert.deepEqual(setup.dependencies.folders.fetchAll(), [otherFolder, bugs, paths]);
    assert.deepEqual(
      boardsProjects.map((project) => fs.existsSync(project.worktreePath)),
      [false, false],
    );
  });

  it('explains how to unlock a worktree locked with no reason', async () => {
    const setup = setUpFolderDeletion([true]);
    const { paths, bugProject } = addFolderTree(setup);
    runGit(setup.repoPath, 'worktree', 'lock', bugProject.worktreePath);

    const deletion = await deleteFolder(setup.dependencies, paths.id);

    assert.deepEqual(deletion?.failures[0]?.explanation, {
      key: 'projects.deleteFolder.locked',
      params: { folder: bugProject.worktreePath },
    });
  });

  it('deletes what is left when the user deletes the folder again', async () => {
    const setup = setUpFolderDeletion([true, true]);
    const { paths, bugProject, outsideProject, otherFolder } = addFolderTree(setup);
    runGit(setup.repoPath, 'worktree', 'lock', bugProject.worktreePath);
    await deleteFolder(setup.dependencies, paths.id);
    runGit(setup.repoPath, 'worktree', 'unlock', bugProject.worktreePath);

    const deletion = await deleteFolder(setup.dependencies, paths.id);

    assert.deepEqual(deletion, { projects: [outsideProject], folders: [otherFolder], failures: [] });
    assert.equal(fs.existsSync(bugProject.worktreePath), false);
  });

  it('deletes an empty folder after a simple confirmation', async () => {
    const setup = setUpFolderDeletion([true]);
    const folder = createFolder(setup.dependencies, { name: 'Boards squad', parentId: null });

    const deletion = await deleteFolder(setup.dependencies, folder.id);

    assert.deepEqual(setup.dependencies.confirmation.requests, [
      {
        message: { key: 'projects.deleteFolder.confirm', params: { name: 'Boards squad' } },
        confirmLabel: { key: 'projects.deleteFolder.delete', params: {} },
      },
    ]);
    assert.deepEqual(deletion, { projects: [], folders: [], failures: [] });
  });
});
