import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createGitCli } from '#main/integrations/git-cli.ts';
import { createGithubCli } from '#main/integrations/github-cli.ts';
import { createTrelloClient } from '#main/integrations/trello-client.ts';
import { runCommand } from '#main/shared/infrastructure/run-command.ts';
import { createSystemGateway } from '#main/shared/infrastructure/system.ts';
import type { TaskProcessRunner } from '#main/scheduling/application/scheduled-tasks.ts';
import type { Project, ProjectFolder, ScheduledTask, TaskStopCause } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { useFakeBinaries } from '#test-support/fake-binaries.ts';
import { SAMPLE_PNG, VALID_TOKEN, startFakeServices } from '#test-support/fake-services.ts';
import {
  createFakeProgramRunner,
  createRecordingTerminals,
  createRecordingWatcher,
  createScriptedConfirmation,
  createTestCollection,
  createTestSettings,
  createTestSkillFinder,
} from '#test-support/fakes.ts';
import { generateIssue, generateTitleOnlyIssue } from '#test-support/generators/issue.ts';
import { generateProjectDraft } from '#test-support/generators/project-draft.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateScheduledTask } from '#test-support/generators/scheduled-task.ts';
import { itParam } from '#test-support/it-param.ts';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { createDevaimFileStore } from '../infrastructure/devaim-files.ts';
import { createFolder } from './manage-folders.ts';
import {
  buildTitlePreview,
  createProject,
  deleteProject,
  fetchIssuePreview,
  listProjects,
  refreshIssueContext,
  updateProject,
} from './manage-projects.ts';

useFakeBinaries();

async function setUpProjects(confirmationAnswers: boolean[] = []) {
  const root = createTemporaryDirectory();
  const services = await startFakeServices();
  after(() => services.close());
  const { repoPath, worktreeDir } = createDemoRepository(root);
  const settings = createTestSettings(root, {
    repoPath,
    worktreeDir,
    baseBranch: 'dev',
    trelloApiKey: 'key',
    secrets: { trelloToken: VALID_TOKEN },
  });
  const git = createGitCli();
  return {
    repoPath,
    services,
    dependencies: {
      settings,
      projects: createTestCollection<Project>(root, 'project'),
      folders: createTestCollection<ProjectFolder>(root, 'folder'),
      devaimFiles: createDevaimFileStore(),
      devaimWatcher: createRecordingWatcher(),
      worktrees: git,
      system: createSystemGateway(),
      github: createGithubCli(),
      trello: createTrelloClient(
        () => ({ apiKey: settings.fetch().trelloApiKey, token: settings.fetchSecret('trelloToken') }),
        services.trelloUrl,
      ),
      confirmation: createScriptedConfirmation(confirmationAnswers),
      terminals: createRecordingTerminals(),
      tasks: createTestCollection<ScheduledTask>(root, 'task'),
      taskProcesses: createFakeProgramRunner('exec sleep 60'),
      ...createTestSkillFinder(root),
    },
  };
}

describe('listProjects', () => {
  it('lists the saved projects as they are, without filling in their repository as loadApp does', () => {
    const projects = createTestCollection<Project>(createTemporaryDirectory(), 'project');
    const withoutRepository = generateProject();
    const withRepository = generateProject({ repositoryId: 'repository-1' });
    projects.insert(withRepository);
    projects.insert(withoutRepository);

    const listed = listProjects({ projects });

    assert.deepEqual(listed, [withoutRepository, withRepository]);
    assert.equal(projects.fetch(withoutRepository.id).repositoryId, undefined);
  });
});

describe('fetchIssuePreview', () => {
  itParam(
    'suggests a bug branch for ${value.label}',
    [
      { label: 'a GitHub issue', reference: 'https://github.com/acme/demo/issues/101', expectedBranch: /^dev-101-fix-csv-invite/ },
      {
        label: 'a Trello card, without ticket number',
        reference: 'https://trello.com/c/Rem1',
        expectedBranch: /^dev-fix-learner-reminders/,
      },
    ],
    async ({ reference, expectedBranch }) => {
      const { dependencies } = await setUpProjects();

      const preview = await fetchIssuePreview(dependencies, reference);

      assert.match(preview.branchSuggestions.bug, expectedBranch);
    },
  );
});

describe('buildTitlePreview', () => {
  it('previews a project without an issue, with a branch named after the title', async () => {
    const { dependencies } = await setUpProjects();

    const preview = buildTitlePreview(dependencies, 'Spike on the cache layer');

    assert.deepEqual(preview.issue, {
      source: 'none',
      key: '',
      number: null,
      title: 'Spike on the cache layer',
      url: '',
      labels: [],
      body: '',
      comments: [],
    });
    assert.equal(preview.branchSuggestions.free, 'dev-spike-cache-layer');
  });
});

describe('createProject', () => {
  it('creates the worktree on a new branch from the base branch, with the project context', async () => {
    const { dependencies } = await setUpProjects();
    const draft = generateProjectDraft();

    const project = await createProject(dependencies, draft);

    assert.equal(runGit(project.worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), draft.branch);
    assert.equal(fs.existsSync(path.join(project.worktreePath, '.devaim', 'brief.md')), true);
    assert.match(fs.readFileSync(path.join(project.worktreePath, '.devaim', 'issue.md'), 'utf8'), new RegExp(`^# ${draft.issue.title}`));
    assert.equal(runGit(project.worktreePath, 'status', '--porcelain'), '');
    assert.deepEqual(dependencies.projects.fetchAll(), [project]);
    assert.equal(dependencies.devaimWatcher.watchedProjectIds.has(project.id), true);
  });

  it('creates a free project from a title only, with an issue file that has no source', async () => {
    const { dependencies } = await setUpProjects();
    const issue = generateTitleOnlyIssue({ title: 'Spike on the cache layer' });

    const project = await createProject(dependencies, generateProjectDraft({ issue, type: 'free', branch: 'dev-spike-cache-layer' }));

    assert.equal(runGit(project.worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'dev-spike-cache-layer');
    assert.equal(
      fs.readFileSync(path.join(project.worktreePath, '.devaim', 'issue.md'), 'utf8'),
      '# Spike on the cache layer\n\n_No description._\n',
    );
  });

  it('refuses a title only for a project that is not free, before creating the worktree', async () => {
    const { dependencies, repoPath } = await setUpProjects();
    const issue = generateTitleOnlyIssue({ title: 'Spike on the cache layer' });

    const act = () => createProject(dependencies, generateProjectDraft({ issue, type: 'bug', branch: 'dev-fix-spike-cache-layer' }));

    await assert.rejects(act, /Only a free project can start from a title\./);
    assert.equal(runGit(repoPath, 'worktree', 'list').trim().split('\n').length, 1);
  });

  it('places the project in the chosen folder', async () => {
    const { dependencies } = await setUpProjects();
    const folder = createFolder(dependencies, { name: 'Paths', parentId: null });

    const project = await createProject(dependencies, generateProjectDraft({ folderId: folder.id }));

    assert.equal(project.folderId, folder.id);
  });

  it('refuses a folder that does not exist, before creating the worktree', async () => {
    const { dependencies, repoPath } = await setUpProjects();

    const act = () => createProject(dependencies, generateProjectDraft({ folderId: 'missing-folder' }));

    await assert.rejects(act, /No folder with id missing-folder/);
    assert.equal(runGit(repoPath, 'worktree', 'list').trim().split('\n').length, 1);
  });

  it('refuses the base branch, before creating the worktree', async () => {
    const { dependencies, repoPath } = await setUpProjects();

    const act = () => createProject(dependencies, generateProjectDraft({ branch: 'dev' }));

    await assert.rejects(
      act,
      (error: unknown) =>
        error instanceof UserFacingError && error.text.key === 'errors.projects.baseBranch' && error.text.params.branch === 'dev',
    );
    assert.equal(runGit(repoPath, 'worktree', 'list').trim().split('\n').length, 1);
  });

  it('returns the existing project when a project of the same type already uses the branch', async () => {
    const { dependencies } = await setUpProjects();
    const draft = generateProjectDraft();
    const firstProject = await createProject(dependencies, draft);

    const secondProject = await createProject(dependencies, draft);

    assert.deepEqual(secondProject, firstProject);
    assert.equal(dependencies.projects.fetchAll().length, 1);
  });

  it('refuses a branch that a project of another type uses, naming the type with its key', async () => {
    const { dependencies } = await setUpProjects();
    const issue = generateIssue({ title: 'CSV invite ignores the new users limit' });
    await createProject(dependencies, generateProjectDraft({ issue, type: 'bug', branch: 'dev-101-csv-invite' }));

    const error = await createProject(dependencies, generateProjectDraft({ issue, type: 'free', branch: 'dev-101-csv-invite' })).catch(
      (caught: unknown) => caught,
    );

    assert.ok(error instanceof UserFacingError);
    assert.deepEqual(error.text, {
      key: 'errors.projects.branchTaken',
      params: {
        title: 'CSV invite ignores the new users limit',
        type: { key: 'domain.projectTypes.bug.label', params: {} },
        branch: 'dev-101-csv-invite',
      },
    });
    assert.equal(dependencies.projects.fetchAll().length, 1);
  });
});

describe('updateProject', () => {
  itParam(
    'moves the project ${value.label}',
    [
      { label: 'into a folder', isMovedToFolder: true },
      { label: 'back to the top level', isMovedToFolder: false },
    ],
    async ({ isMovedToFolder }) => {
      const { dependencies } = await setUpProjects();
      const folder = createFolder(dependencies, { name: 'Paths', parentId: null });
      const project = await createProject(dependencies, generateProjectDraft({ folderId: isMovedToFolder ? null : folder.id }));
      const folderId = isMovedToFolder ? folder.id : null;

      const movedProject = updateProject(dependencies, project.id, { folderId });

      assert.equal(movedProject.folderId, folderId);
      assert.equal(dependencies.projects.fetch(project.id).folderId, folderId);
    },
  );
});

describe('refreshIssueContext', () => {
  it('keeps the issue file of a project that has no issue', async () => {
    const { dependencies } = await setUpProjects();
    const issue = generateTitleOnlyIssue({ title: 'Spike on the cache layer' });
    const project = await createProject(dependencies, generateProjectDraft({ issue, type: 'free', branch: 'dev-spike-cache-layer' }));

    await refreshIssueContext(dependencies, project.id);

    assert.equal(
      fs.readFileSync(path.join(project.worktreePath, '.devaim', 'issue.md'), 'utf8'),
      '# Spike on the cache layer\n\n_No description._\n',
    );
  });

  it('downloads Trello card images into .devaim/issue-media and refreshes them when the card changes', async () => {
    const { dependencies, services } = await setUpProjects();
    const card = services.trelloCards.get('Rem1');
    assert.ok(card);
    card.attachments = [{ id: 'att-1', name: 'before.png', mimeType: 'image/png', content: SAMPLE_PNG }];
    const preview = await fetchIssuePreview(dependencies, 'https://trello.com/c/Rem1');
    const project = await createProject(
      dependencies,
      generateProjectDraft({ issue: preview.issue, type: 'dri', branch: 'dev-learner-reminders' }),
    );

    const beforeMarkdown = fs.readFileSync(path.join(project.worktreePath, '.devaim', 'issue.md'), 'utf8');
    assert.match(beforeMarkdown, /!\[before\.png\]\(issue-media\/before\.png\)/);
    assert.deepEqual(fs.readFileSync(path.join(project.worktreePath, '.devaim', 'issue-media', 'before.png')), SAMPLE_PNG);

    const updatedBytes = Buffer.concat([SAMPLE_PNG, Buffer.from('v2')]);
    card.attachments = [{ id: 'att-2', name: 'after.png', mimeType: 'image/png', content: updatedBytes }];

    await refreshIssueContext(dependencies, project.id);

    const afterMarkdown = fs.readFileSync(path.join(project.worktreePath, '.devaim', 'issue.md'), 'utf8');
    assert.match(afterMarkdown, /!\[after\.png\]\(issue-media\/after\.png\)/);
    assert.equal(fs.existsSync(path.join(project.worktreePath, '.devaim', 'issue-media', 'before.png')), false);
    assert.deepEqual(fs.readFileSync(path.join(project.worktreePath, '.devaim', 'issue-media', 'after.png')), updatedBytes);
  });
});

describe('deleteProject', () => {
  it('keeps everything when the user cancels', async () => {
    const { dependencies } = await setUpProjects([false]);
    const project = await createProject(dependencies, generateProjectDraft());

    const isDeleted = await deleteProject(dependencies, project.id);

    assert.equal(isDeleted, false);
    assert.equal(fs.existsSync(project.worktreePath), true);
    assert.deepEqual(dependencies.projects.fetchAll(), [project]);
  });

  it('deletes the worktree, stops its terminals and keeps the branch', async () => {
    const { dependencies, repoPath } = await setUpProjects([true]);
    const project = await createProject(dependencies, generateProjectDraft());

    const isDeleted = await deleteProject(dependencies, project.id);

    assert.equal(isDeleted, true);
    assert.equal(fs.existsSync(project.worktreePath), false);
    assert.match(runGit(repoPath, 'branch', '--list', project.branch), new RegExp(project.branch));
    assert.deepEqual(dependencies.projects.fetchAll(), []);
    assert.deepEqual(dependencies.terminals.stoppedPrefixes, [`${project.id}:`]);
    assert.equal(dependencies.devaimWatcher.watchedProjectIds.has(project.id), false);
  });

  it('stops the running scheduled run of the project before it deletes the worktree', async () => {
    const { dependencies } = await setUpProjects([true]);
    const project = await createProject(dependencies, generateProjectDraft());
    const task = generateScheduledTask({ projectId: project.id });
    dependencies.tasks.insert(task);
    const runEnds = startRecordedRun(dependencies.taskProcesses, { taskId: task.id, cwd: project.worktreePath });

    await deleteProject(dependencies, project.id);

    assert.deepEqual(runEnds, [{ stopCause: 'project-deletion', hasWorktree: true }]);
  });

  it('keeps watching the files of the project when its worktree cannot be removed', async () => {
    const { dependencies, repoPath } = await setUpProjects([true]);
    const project = await createProject(dependencies, generateProjectDraft());
    runGit(repoPath, 'worktree', 'lock', project.worktreePath);

    const act = () => deleteProject(dependencies, project.id);

    await assert.rejects(act, /cannot remove a locked working tree/);
    assert.deepEqual(dependencies.projects.fetchAll(), [project]);
    assert.equal(dependencies.devaimWatcher.watchedProjectIds.has(project.id), true);
  });

  itParam(
    'deletes a worktree with uncommitted changes only after a second yes (second answer: ${value.secondAnswer})',
    [{ secondAnswer: false }, { secondAnswer: true }],
    async ({ secondAnswer }) => {
      const { dependencies } = await setUpProjects([true, secondAnswer]);
      const project = await createProject(dependencies, generateProjectDraft());
      fs.appendFileSync(path.join(project.worktreePath, 'src', 'invite.ts'), '// draft\n');

      const isDeleted = await deleteProject(dependencies, project.id);

      assert.equal(isDeleted, secondAnswer);
      assert.equal(fs.existsSync(project.worktreePath), !secondAnswer);
      assert.equal(dependencies.confirmation.requests[1]?.message.key, 'projects.deleteProject.uncommittedConfirm');
    },
  );

  itParam(
    'deletes a project whose .git/worktrees metadata was removed only after confirming the untracked warning (second answer: ${value.secondAnswer})',
    [{ secondAnswer: false }, { secondAnswer: true }],
    async ({ secondAnswer }) => {
      const { dependencies, repoPath } = await setUpProjects([true, secondAnswer]);
      const project = await createProject(dependencies, generateProjectDraft());
      const worktreeName = path.basename(project.worktreePath);
      fs.rmSync(path.join(repoPath, '.git', 'worktrees', worktreeName), { recursive: true, force: true });

      const isDeleted = await deleteProject(dependencies, project.id);

      assert.equal(isDeleted, secondAnswer);
      assert.equal(dependencies.confirmation.requests[1]?.message.key, 'projects.deleteProject.untrackedConfirm');
      assert.equal(fs.existsSync(project.worktreePath), !secondAnswer);
      assert.equal(dependencies.projects.fetchAll().length, secondAnswer ? 0 : 1);
      assert.match(runGit(repoPath, 'branch', '--list', project.branch), new RegExp(project.branch));
    },
  );

  it('finishes removing the folder and removes the project when git worktree remove fails partway', async () => {
    const { dependencies, repoPath } = await setUpProjects([true]);
    const project = await createProject(dependencies, generateProjectDraft());
    const worktreeName = path.basename(project.worktreePath);
    const realGit = (cwd: string, args: string[]) => runCommand('git', args, { cwd });
    dependencies.worktrees = createGitCli({
      async runGit(cwd, args) {
        if (args[0] === 'worktree' && args[1] === 'remove') {
          fs.rmSync(path.join(repoPath, '.git', 'worktrees', worktreeName), { recursive: true, force: true });
          fs.rmSync(path.join(project.worktreePath, 'src', 'invite.ts'), { force: true });
          throw new Error(`error: failed to delete '${project.worktreePath}': Directory not empty`);
        }
        return realGit(cwd, args);
      },
    });

    const isDeleted = await deleteProject(dependencies, project.id);

    assert.equal(isDeleted, true);
    assert.equal(fs.existsSync(project.worktreePath), false);
    assert.deepEqual(dependencies.projects.fetchAll(), []);
    assert.equal(runGit(repoPath, 'worktree', 'list').includes(worktreeName), false);
  });

  it('shows the git error and blocking file when a partial failure still cannot be removed, then succeeds on retry', async () => {
    const { dependencies, repoPath } = await setUpProjects([true, true, true]);
    const project = await createProject(dependencies, generateProjectDraft());
    const blockedDir = path.join(project.worktreePath, 'src');
    const blockedFile = path.join(blockedDir, 'invite.ts');
    fs.chmodSync(blockedDir, 0o555);
    try {
      const error = await deleteProject(dependencies, project.id).catch((caught: unknown) => caught);

      assert.ok(error instanceof UserFacingError);
      assert.equal(error.text.key, 'errors.git.worktreeRemovalBlocked');
      assert.match(String(error.text.params.gitError), /failed to delete/i);
      assert.equal(error.text.params.file, blockedFile);
      assert.deepEqual(dependencies.projects.fetchAll(), [project]);
      assert.equal(dependencies.devaimWatcher.watchedProjectIds.has(project.id), true);

      fs.chmodSync(blockedDir, 0o755);
      const retried = await deleteProject(dependencies, project.id);

      assert.equal(retried, true);
      assert.equal(dependencies.confirmation.requests[2]?.message.key, 'projects.deleteProject.untrackedConfirm');
      assert.equal(fs.existsSync(project.worktreePath), false);
      assert.deepEqual(dependencies.projects.fetchAll(), []);
      assert.match(runGit(repoPath, 'branch', '--list', project.branch), new RegExp(project.branch));
    } finally {
      if (fs.existsSync(blockedDir)) fs.chmodSync(blockedDir, 0o755);
    }
  });
});

function startRecordedRun(taskProcesses: TaskProcessRunner, { taskId, cwd }: { taskId: string; cwd: string }) {
  const runEnds: Array<{ stopCause: TaskStopCause | null; hasWorktree: boolean }> = [];
  const logPath = taskProcesses.buildLogPath(taskId, new Date().toISOString());
  taskProcesses.start({ taskId, args: [], cwd, configContent: '{}', logPath, notice: null }, ({ stopCause }) =>
    runEnds.push({ stopCause, hasWorktree: fs.existsSync(cwd) }),
  );
  return runEnds;
}
