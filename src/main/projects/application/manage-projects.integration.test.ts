import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createGitCli } from '#main/integrations/git-cli.ts';
import { createGithubCli } from '#main/integrations/github-cli.ts';
import { createTrelloClient } from '#main/integrations/trello-client.ts';
import { createSystemGateway } from '#main/shared/infrastructure/system.ts';
import type { Project, ProjectFolder } from '#shared/contract';
import { useFakeBinaries } from '#test-support/fake-binaries.ts';
import { VALID_TOKEN, startFakeServices } from '#test-support/fake-services.ts';
import {
  createRecordingTerminals,
  createRecordingWatcher,
  createScriptedConfirmation,
  createTestCollection,
  createTestSettings,
  createTestSkillFinder,
} from '#test-support/fakes.ts';
import { generateProjectDraft } from '#test-support/generators/project-draft.ts';
import { itParam } from '#test-support/it-param.ts';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { createDevaimFileStore } from '../infrastructure/devaim-files.ts';
import { createFolder } from './manage-folders.ts';
import { createProject, deleteProject, fetchIssuePreview, updateProject } from './manage-projects.ts';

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
      ...createTestSkillFinder(root),
    },
  };
}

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

  it('returns the existing project when its worktree already exists', async () => {
    const { dependencies } = await setUpProjects();
    const draft = generateProjectDraft();
    const firstProject = await createProject(dependencies, draft);

    const secondProject = await createProject(dependencies, draft);

    assert.deepEqual(secondProject, firstProject);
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
      assert.equal(dependencies.confirmation.requests[1]?.message.key, 'The worktree has {count} uncommitted changes. Delete it anyway?');
    },
  );
});
