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
  createClosedConversations,
  createFakeProgramRunner,
  createRecordingTerminals,
  createRecordingWatcher,
  createScriptedConfirmation,
  createTestCollection,
  createTestSettings,
  createTestSkillFinder,
  refuseNetwork,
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
  const notified: Array<[event: string, payload: unknown]> = [];
  return {
    repoPath,
    services,
    notified,
    dependencies: {
      notify: (event: string, payload: unknown) => notified.push([event, payload]),
      settings,
      projects: createTestCollection<Project>(root, 'project'),
      folders: createTestCollection<ProjectFolder>(root, 'folder'),
      devaimFiles: createDevaimFileStore(),
      devaimWatcher: createRecordingWatcher(),
      worktrees: git,
      system: createSystemGateway(),
      github: createGithubCli({ fetchUrl: refuseNetwork }),
      trello: createTrelloClient(
        () => ({ apiKey: settings.fetch().trelloApiKey, token: settings.fetchSecret('trelloToken') }),
        services.trelloUrl,
      ),
      confirmation: createScriptedConfirmation(confirmationAnswers),
      terminals: createRecordingTerminals(),
      openConversations: createClosedConversations(),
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
      { label: 'a GitHub issue', reference: 'https://github.com/acme/demo/issues/101', expectedBranch: /^dev-101-fix-csv-import/ },
      {
        label: 'a Trello card, without ticket number',
        reference: 'https://trello.com/c/Rem1',
        expectedBranch: /^dev-fix-weekly-reminders/,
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
  it('gives two free projects separate deliveries of the same quick prompt preview', async () => {
    const { dependencies } = await setUpProjects();
    const issue = generateTitleOnlyIssue();
    const handoff = { id: 'preview', title: issue.title, transcript: 'User: Where is the count?' };
    const source = {
      previewId: 'original',
      handoff,
      isAutoMode: false,
      shareWithExisting: async () => assert.fail('Expected a new project'),
    };
    const draft = generateProjectDraft({ issue, type: 'free', branch: 'dev-first' });

    const first = await createProject(dependencies, draft, source);
    const second = await createProject(dependencies, { ...draft, branch: 'dev-second' }, source);

    const firstDelivery = first.quickPromptHandoffs?.[0];
    const secondDelivery = second.quickPromptHandoffs?.[0];
    assert.ok(firstDelivery?.deliveryId && secondDelivery?.deliveryId);
    assert.notEqual(firstDelivery.deliveryId, secondDelivery.deliveryId);
    assert.equal(firstDelivery.transcript, handoff.transcript);
    assert.equal(secondDelivery.transcript, handoff.transcript);
  });

  it('reuses a Free project only for the preview that created it, even after its first delivery was cancelled', async (t) => {
    const { dependencies } = await setUpProjects();
    const issue = generateTitleOnlyIssue();
    const draft = generateProjectDraft({ issue, type: 'free', branch: 'dev-original' });
    const handoff = { id: 'transcript', title: issue.title, transcript: 'User: Where is the count?' };
    const shareWithExisting = t.mock.fn(async (id: string) => dependencies.projects.fetch(id));
    const source = { previewId: 'original', handoff, isAutoMode: false, shareWithExisting };
    const project = await createProject(dependencies, draft, source);
    dependencies.projects.update(project.id, { quickPromptHandoffs: [] });

    await assert.rejects(createProject(dependencies, draft, { ...source, previewId: 'other' }), { message: 'errors.projects.branchTaken' });
    const retry = await createProject(dependencies, draft, source);

    assert.equal(retry.id, project.id);
    assert.equal(shareWithExisting.mock.callCount(), 1);
  });

  it('refuses to share a preview with a different branch that has the same worktree name', async (t) => {
    const { dependencies } = await setUpProjects();
    const issue = generateTitleOnlyIssue();
    const draft = generateProjectDraft({ issue, type: 'free', branch: 'dev-team-one' });
    const handoff = { id: 'preview', title: issue.title, transcript: 'User: Where is the count?' };
    const shareWithExisting = t.mock.fn(async (id: string) => dependencies.projects.fetch(id));
    const source = { previewId: 'original', handoff, isAutoMode: false, shareWithExisting };
    const project = await createProject(dependencies, draft, source);

    await assert.rejects(createProject(dependencies, { ...draft, branch: 'team-one' }, source), { message: 'errors.projects.branchTaken' });

    assert.equal(shareWithExisting.mock.callCount(), 0);
    assert.deepEqual(dependencies.projects.fetchAll(), [project]);
  });

  it('does not treat a transcript added to an existing Free project as a creation retry', async (t) => {
    const { dependencies } = await setUpProjects();
    const issue = generateTitleOnlyIssue({ title: 'Invite count' });
    const draft = generateProjectDraft({ issue, type: 'free', branch: 'dev-invite-count' });
    const project = await createProject(dependencies, draft);
    const handoff = { id: 'transcript', title: 'The invite count?', transcript: 'User: The invite count?' };
    const existing = dependencies.projects.update(project.id, { quickPromptHandoffs: [handoff] });
    const shareWithExisting = t.mock.fn(async () => existing);
    const source = { previewId: 'preview', handoff, isAutoMode: true, shareWithExisting };

    await assert.rejects(createProject(dependencies, draft, source), { message: 'errors.projects.branchTaken' });

    assert.equal(shareWithExisting.mock.callCount(), 0);
    assert.deepEqual(dependencies.projects.fetchAll(), [existing]);
  });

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
    const folder = createFolder(dependencies, { name: 'Boards', parentId: null });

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
    const issue = generateIssue({ title: 'CSV import ignores the row limit' });
    await createProject(dependencies, generateProjectDraft({ issue, type: 'bug', branch: 'dev-101-csv-import' }));

    const error = await createProject(dependencies, generateProjectDraft({ issue, type: 'free', branch: 'dev-101-csv-import' })).catch(
      (caught: unknown) => caught,
    );

    assert.ok(error instanceof UserFacingError);
    assert.deepEqual(error.text, {
      key: 'errors.projects.branchTaken',
      params: {
        title: 'CSV import ignores the row limit',
        type: { key: 'domain.projectTypes.bug.label', params: {} },
        branch: 'dev-101-csv-import',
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
      const folder = createFolder(dependencies, { name: 'Boards', parentId: null });
      const project = await createProject(dependencies, generateProjectDraft({ folderId: isMovedToFolder ? null : folder.id }));
      const folderId = isMovedToFolder ? folder.id : null;

      const movedProject = updateProject(dependencies, project.id, { folderId });

      assert.equal(movedProject.folderId, folderId);
      assert.equal(dependencies.projects.fetch(project.id).folderId, folderId);
    },
  );
});

describe('the images of a GitHub issue', () => {
  const ATTACHMENT_URL = 'https://github.com/user-attachments/assets/b27c3e45-6cd8-43e3-b115-bb19ecb810a5';
  const MISSING_URL = 'https://github.com/user-attachments/assets/0a0b0c0d-missing';
  const EXPORT_MENU_URL = 'https://github.com/user-attachments/assets/5d1c0e2f-3a4b-4c5d-8e9f-0a1b2c3d4e5f';

  // GitHub, as the adapter answers it: a JPEG for each image, and a 404 for the missing one.
  function createImageSource() {
    const downloads: string[] = [];
    const github = {
      ...createGithubCli({ fetchUrl: refuseNetwork }),
      downloadImage: (url: string) => {
        downloads.push(url);
        if (url === MISSING_URL) return Promise.reject(new Error(`GitHub answered 404 for ${url}.`));
        return Promise.resolve({ content: SAMPLE_PNG, mimeType: 'image/jpeg' });
      },
    };
    return { github, downloads };
  }

  it('downloads the images that GitHub hosts into .devaim/issue-media, named after their type, and keeps the others as links', async () => {
    const { dependencies } = await setUpProjects();
    const { github, downloads } = createImageSource();
    const issue = generateIssue({
      body: `![Dialog](${ATTACHMENT_URL})\n\n![Gone](${MISSING_URL})\n\n![Elsewhere](https://i.imgur.com/shot.png)`,
      comments: [{ author: 'alex', createdAt: '2026-12-10T09:00:00Z', body: `Same here: ![Dialog](${ATTACHMENT_URL})` }],
    });

    const project = await createProject({ ...dependencies, github }, generateProjectDraft({ issue }));

    const markdown = fs.readFileSync(path.join(project.worktreePath, '.devaim', 'issue.md'), 'utf8');
    assert.deepEqual(markdown.match(/!\[[^\]]*\]\([^)]*\)/g), [
      '![Dialog](issue-media/b27c3e45-6cd8-43e3-b115-bb19ecb810a5.jpg)',
      `![Gone](${MISSING_URL})`,
      '![Elsewhere](https://i.imgur.com/shot.png)',
      '![Dialog](issue-media/b27c3e45-6cd8-43e3-b115-bb19ecb810a5.jpg)',
    ]);
    assert.deepEqual(fs.readdirSync(path.join(project.worktreePath, '.devaim', 'issue-media')), [
      'b27c3e45-6cd8-43e3-b115-bb19ecb810a5.jpg',
    ]);
    assert.deepEqual(
      fs.readFileSync(path.join(project.worktreePath, '.devaim', 'issue-media', 'b27c3e45-6cd8-43e3-b115-bb19ecb810a5.jpg')),
      SAMPLE_PNG,
    );
    assert.deepEqual(downloads, [ATTACHMENT_URL, MISSING_URL]);
  });

  it('downloads them again when it refreshes the issue', async () => {
    const { dependencies } = await setUpProjects();
    const { github, downloads } = createImageSource();
    const preview = await fetchIssuePreview(dependencies, 'https://github.com/acme/demo/issues/104');
    const project = await createProject(
      { ...dependencies, github },
      generateProjectDraft({ issue: preview.issue, branch: 'dev-104-export' }),
    );
    const mediaPath = path.join(project.worktreePath, '.devaim', 'issue-media');
    fs.writeFileSync(path.join(mediaPath, 'stale.png'), SAMPLE_PNG);

    await refreshIssueContext({ ...dependencies, github }, project.id);

    assert.deepEqual(downloads, [EXPORT_MENU_URL, EXPORT_MENU_URL]);
    assert.deepEqual(fs.readdirSync(mediaPath), ['5d1c0e2f-3a4b-4c5d-8e9f-0a1b2c3d4e5f.jpg']);
    assert.match(
      fs.readFileSync(path.join(project.worktreePath, '.devaim', 'issue.md'), 'utf8'),
      /<img width="640" alt="Export menu" src="issue-media\/5d1c0e2f-3a4b-4c5d-8e9f-0a1b2c3d4e5f\.jpg" \/>/,
    );
  });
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
      generateProjectDraft({ issue: preview.issue, type: 'dri', branch: 'dev-weekly-reminders' }),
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

  it('renames the project and its brief when the issue was renamed at its source, and tells the window', async () => {
    const { dependencies, services, notified } = await setUpProjects();
    const preview = await fetchIssuePreview(dependencies, 'https://trello.com/c/Rem1');
    const project = await createProject(
      dependencies,
      generateProjectDraft({ issue: preview.issue, type: 'bug', branch: 'dev-fix-reminders' }),
    );
    const card = services.trelloCards.get('Rem1');
    assert.ok(card);
    card.name = 'Weekly reminders sent by their team lead';

    await refreshIssueContext(dependencies, project.id);

    const renamedProject = { ...project, issue: { ...project.issue, title: 'Weekly reminders sent by their team lead' } };
    const readDevaimFile = (fileName: string) => fs.readFileSync(path.join(project.worktreePath, '.devaim', fileName), 'utf8');
    assert.deepEqual(dependencies.projects.fetch(project.id), renamedProject);
    assert.deepEqual(notified, [['projectUpdated', renamedProject]]);
    assert.match(readDevaimFile('brief.md'), /^Title: Weekly reminders sent by their team lead$/m);
    assert.match(readDevaimFile('issue.md'), /^# Weekly reminders sent by their team lead$/m);
    assert.match(readDevaimFile('investigation.md'), /^# Investigation: Weekly reminders by team lead$/m);
  });

  it('leaves the project and its brief alone when the title did not change', async () => {
    const { dependencies, notified } = await setUpProjects();
    const preview = await fetchIssuePreview(dependencies, 'https://trello.com/c/Rem1');
    const project = await createProject(
      dependencies,
      generateProjectDraft({ issue: preview.issue, type: 'dri', branch: 'dev-weekly-reminders' }),
    );
    const briefPath = path.join(project.worktreePath, '.devaim', 'brief.md');
    fs.writeFileSync(briefPath, '# Brief edited by hand\n');

    await refreshIssueContext(dependencies, project.id);

    assert.deepEqual(dependencies.projects.fetch(project.id), project);
    assert.deepEqual(notified, []);
    assert.equal(fs.readFileSync(briefPath, 'utf8'), '# Brief edited by hand\n');
  });

  it('renames nothing when the project was deleted while devaim read the renamed issue', async () => {
    const { dependencies, services, notified } = await setUpProjects();
    const preview = await fetchIssuePreview(dependencies, 'https://trello.com/c/Rem1');
    const project = await createProject(
      dependencies,
      generateProjectDraft({ issue: preview.issue, type: 'dri', branch: 'dev-weekly-reminders' }),
    );
    const card = services.trelloCards.get('Rem1');
    assert.ok(card);
    card.name = 'Weekly reminders sent by their team lead';
    const trello = {
      ...dependencies.trello,
      fetchCard: async (cardId: string) => {
        const issue = await dependencies.trello.fetchCard(cardId);
        dependencies.projects.remove(project.id);
        return issue;
      },
    };

    await refreshIssueContext({ ...dependencies, trello }, project.id);

    assert.equal(dependencies.projects.has(project.id), false);
    assert.deepEqual(notified, []);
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

  it('deletes the worktree, stops its agent and its terminals, and keeps the branch', async () => {
    const { dependencies, repoPath } = await setUpProjects([true]);
    const project = await createProject(dependencies, generateProjectDraft());

    const isDeleted = await deleteProject(dependencies, project.id);

    assert.equal(isDeleted, true);
    assert.equal(fs.existsSync(project.worktreePath), false);
    assert.match(runGit(repoPath, 'branch', '--list', project.branch), new RegExp(project.branch));
    assert.deepEqual(dependencies.projects.fetchAll(), []);
    assert.deepEqual(dependencies.terminals.stoppedPrefixes, [`${project.id}:`]);
    assert.deepEqual(dependencies.openConversations.endedProjectIds, [project.id]);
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
