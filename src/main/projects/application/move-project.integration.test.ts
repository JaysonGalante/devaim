import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createGitCli } from '#main/integrations/git-cli.ts';
import { addRepository } from '#main/settings/application/manage-repositories.ts';
import type { DevaimRequestKind, Project } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import {
  createClosedConversations,
  createRecordingTerminals,
  createRecordingWatcher,
  createScriptedConfirmation,
  createTestCollection,
  createTestSettings,
} from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { createDevaimFileStore } from '../infrastructure/devaim-files.ts';
import { moveProject } from './move-project.ts';

describe('moveProject', () => {
  it('creates the new worktree, runs setup, copies .devaim/, rewrites brief, moves the OpenCode session, restarts tasks, and deletes a clean pushed old worktree', async () => {
    const { dependencies, project, secondRepo, secondRepoId, movedSessions, setupCommands, rewrittenBriefs, restartedTasks, terminals } =
      await setUpMoveScenario({ confirmDeleteOld: true });
    const oldWorktreePath = project.worktreePath;
    const oldBranch = project.branch;

    const result = await moveProject(dependencies, project.id, { repositoryId: secondRepoId, branch: 'main-101-moved' });

    assert.equal(result.project.repositoryId, secondRepoId);
    assert.equal(result.project.branch, 'main-101-moved');
    assert.equal(result.project.worktreePath, path.join(secondRepo.worktreeDir, '101-moved'));
    assert.equal(result.project.status, 'ready');
    assert.deepEqual(setupCommands, [{ command: 'echo setup', cwd: result.project.worktreePath }]);
    assert.equal(rewrittenBriefs.length, 1);
    assert.equal(rewrittenBriefs[0]?.branch, 'main-101-moved');
    assert.equal(fs.readFileSync(path.join(result.project.worktreePath, '.devaim', 'brief.md'), 'utf8'), '# Brief');
    // The agent has ended by then: two programs never run the same session.
    assert.deepEqual(movedSessions, [{ sessionId: 'ses_123', directory: result.project.worktreePath, endedAgents: [project.id] }]);
    assert.deepEqual(terminals.stoppedPrefixes, [`${project.id}:`]);
    assert.deepEqual(restartedTasks, ['task-1']);
    assert.equal(result.cleanup.status, 'deleted');
    assert.equal(fs.existsSync(oldWorktreePath), false);
    assert.equal(await dependencies.worktrees.branchExists({ repoPath: dependencies.settings.fetch().repoPath, branch: oldBranch }), false);
  });

  it('keeps the old worktree when locked or when detached HEAD has unpushed commits, and does not fail the move if cleanup fails', async () => {
    const { dependencies, project, secondRepoId } = await setUpMoveScenario({ confirmDeleteOld: true });
    runGit(project.worktreePath, 'checkout', '--detach');
    fs.writeFileSync(path.join(project.worktreePath, 'detached.txt'), 'work\n');
    runGit(project.worktreePath, 'add', 'detached.txt');
    runGit(project.worktreePath, 'commit', '-qm', 'Detached commit');

    const result = await moveProject(dependencies, project.id, { repositoryId: secondRepoId, branch: 'main-101-detached' });

    assert.equal(result.cleanup.status, 'kept-unsafe');
    assert.equal(result.cleanup.reason?.key, 'projects.moveProject.keptDifferentBranch');
    assert.equal(fs.existsSync(project.worktreePath), true);
  });

  it('rolls back when setup fails and keeps the project on its old folder', async () => {
    const { dependencies, project, secondRepo, secondRepoId } = await setUpMoveScenario({ failSetup: true });
    const oldWorktreePath = project.worktreePath;

    await assert.rejects(
      () => moveProject(dependencies, project.id, { repositoryId: secondRepoId, branch: 'main-101-setup-fail' }),
      /setup failed/,
    );

    assert.equal(dependencies.projects.fetch(project.id).worktreePath, oldWorktreePath);
    assert.equal(fs.existsSync(path.join(secondRepo.worktreeDir, '101-setup-fail')), false);
    assert.equal(await dependencies.worktrees.branchExists({ repoPath: secondRepo.repoPath, branch: 'main-101-setup-fail' }), false);
  });

  it('leaves the project in place while an implementation with its old plan path is queued', async () => {
    // The feature has a queued implementation even if nobody is viewing its conversation.
    const { dependencies, project, secondRepo, secondRepoId, movedSessions, setupCommands } = await setUpMoveScenario({
      queued: ['implement-plan'],
    });
    dependencies.projects.update(project.id, { type: 'feature' });
    const draft = { repositoryId: secondRepoId, branch: 'main-101-plan' };

    // Refuse the move before creating the destination, running setup, or moving the session.
    await assert.rejects(() => moveProject(dependencies, project.id, draft), new UserFacingError('errors.projects.movePlanQueued'));
    assert.equal(dependencies.projects.fetch(project.id).worktreePath, project.worktreePath);
    assert.equal(fs.existsSync(path.join(secondRepo.worktreeDir, '101-plan')), false);
    assert.deepEqual(setupCommands, []);
    assert.deepEqual(movedSessions, []);
  });

  it('waits for the agent to read the queued Quick prompts brief before moving a Free project', async () => {
    const queued: DevaimRequestKind[] = ['quick-prompt'];
    const { dependencies, project, secondRepoId, movedSessions, setupCommands } = await setUpMoveScenario({ queued });
    dependencies.projects.update(project.id, {
      type: 'free',
      quickPromptHandoffs: [{ id: 'preview', title: 'The count', transcript: null, deliveredSessionId: project.agentSessionId }],
    });
    const draft = { repositoryId: secondRepoId, branch: 'main-invite-count' };

    await assert.rejects(moveProject(dependencies, project.id, draft), new UserFacingError('errors.projects.movePromptQueued'));

    assert.deepEqual(setupCommands, []);
    assert.deepEqual(movedSessions, []);
    assert.equal(fs.existsSync(path.join(project.worktreePath, '.devaim', 'brief.md')), true);

    // The delivery record stays for deduplication, but the inbox now allows the move.
    queued.length = 0;
    const result = await moveProject(dependencies, project.id, draft);
    assert.equal(result.project.branch, draft.branch);
    assert.equal(result.cleanup.status, 'deleted');
  });

  it('moves the first session even when it finishes starting as the project closes', async () => {
    const { dependencies, project, secondRepoId, movedSessions } = await setUpStartingProject();

    const result = await moveProject(dependencies, project.id, { repositoryId: secondRepoId, branch: 'main-first' });

    assert.equal(result.project.agentSessionId, 'ses_first');
    assert.deepEqual(movedSessions, [{ sessionId: 'ses_first', directory: result.project.worktreePath, endedAgents: [project.id] }]);
    assert.equal(result.cleanup.status, 'deleted');
  });

  it('checks the first session for an unread handoff accepted during startup', async () => {
    const { dependencies, project, secondRepoId, movedSessions } = await setUpStartingProject(['quick-prompt']);
    const draft = { repositoryId: secondRepoId, branch: 'main-unread' };

    await assert.rejects(moveProject(dependencies, project.id, draft), new UserFacingError('errors.projects.movePromptQueued'));

    assert.deepEqual(movedSessions, []);
    assert.equal(dependencies.projects.fetch(project.id).worktreePath, project.worktreePath);
    assert.equal(fs.existsSync(path.join(project.worktreePath, '.devaim', 'brief.md')), true);
  });

  it('returns the newly started session to the old worktree when the move rolls back', async () => {
    const { dependencies, project, secondRepo, secondRepoId, movedSessions } = await setUpStartingProject();
    dependencies.devaimWatcher.watch = (target) => {
      if (target.worktreePath !== project.worktreePath) throw new Error('Cannot watch destination');
    };
    const draft = { repositoryId: secondRepoId, branch: 'main-first' };

    await assert.rejects(moveProject(dependencies, project.id, draft), /Cannot watch destination/);

    assert.deepEqual(movedSessions, [
      { sessionId: 'ses_first', directory: path.join(secondRepo.worktreeDir, 'first'), endedAgents: [project.id] },
      { sessionId: 'ses_first', directory: project.worktreePath, endedAgents: [project.id] },
    ]);
    assert.equal(dependencies.projects.fetch(project.id).agentSessionId, 'ses_first');
  });

  it('rolls back a move if a pending handoff reaches the inbox during setup', async () => {
    const queued: DevaimRequestKind[] = [];
    const { dependencies, project, secondRepo, secondRepoId, movedSessions } = await setUpMoveScenario({ queued });
    dependencies.projects.update(project.id, {
      quickPromptHandoffs: [{ id: 'preview', title: 'The count', transcript: 'User: Where is the count?' }],
    });
    dependencies.runSetupCommand = async () => {
      queued.push('quick-prompt');
    };
    const draft = { repositoryId: secondRepoId, branch: 'main-pending' };

    await assert.rejects(moveProject(dependencies, project.id, draft), new UserFacingError('errors.projects.movePromptQueued'));

    assert.deepEqual(movedSessions, []);
    assert.equal(dependencies.projects.fetch(project.id).worktreePath, project.worktreePath);
    assert.equal(fs.existsSync(path.join(secondRepo.worktreeDir, 'pending')), false);
  });

  it('keeps the old worktree and branch and explains why when there are uncommitted changes or unpushed commits', async () => {
    const { dependencies, project, secondRepoId } = await setUpMoveScenario({ confirmDeleteOld: true });
    fs.writeFileSync(path.join(project.worktreePath, 'local.txt'), 'unpushed\n');
    runGit(project.worktreePath, 'add', 'local.txt');
    runGit(project.worktreePath, 'commit', '-qm', 'Local commit');
    fs.writeFileSync(path.join(project.worktreePath, 'dirty.txt'), 'uncommitted\n');

    const result = await moveProject(dependencies, project.id, { repositoryId: secondRepoId, branch: 'main-101-dirty-old' });

    assert.equal(result.cleanup.status, 'kept-unsafe');
    assert.equal(result.cleanup.reason?.key, 'projects.moveProject.keptDirtyAndUnpushed');
    assert.equal(fs.existsSync(project.worktreePath), true);
  });

  it('keeps the project on its old folder and removes the new worktree when moving the OpenCode session fails', async () => {
    const { dependencies, project, secondRepo, secondRepoId } = await setUpMoveScenario({ failMoveSession: true });
    const oldWorktreePath = project.worktreePath;

    await assert.rejects(
      () => moveProject(dependencies, project.id, { repositoryId: secondRepoId, branch: 'main-101-rollback' }),
      /session move failed/,
    );

    const stored = dependencies.projects.fetch(project.id);
    assert.equal(stored.worktreePath, oldWorktreePath);
    assert.equal(fs.existsSync(path.join(secondRepo.worktreeDir, '101-rollback')), false);
    assert.equal(await dependencies.worktrees.branchExists?.({ repoPath: secondRepo.repoPath, branch: 'main-101-rollback' }), false);
  });

  it('refuses the base branch and a branch already used by another project', async () => {
    const { dependencies, project, secondRepoId } = await setUpMoveScenario({});
    dependencies.projects.insert(
      generateProject({ id: 'other', repositoryId: secondRepoId, branch: 'main-taken', worktreePath: '/taken' }),
    );

    await assert.rejects(
      () => moveProject(dependencies, project.id, { repositoryId: secondRepoId, branch: 'main' }),
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.projects.baseBranch',
    );
    await assert.rejects(
      () => moveProject(dependencies, project.id, { repositoryId: secondRepoId, branch: 'main-taken' }),
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.projects.branchTaken',
    );
  });
});

async function setUpStartingProject(queued: DevaimRequestKind[] = []) {
  const scenario = await setUpMoveScenario({ queued });
  const { dependencies, project } = scenario;
  const handoff = { id: 'preview', title: 'The count', transcript: 'User: Where is the count?' };
  dependencies.projects.update(project.id, { type: 'free', agentSessionId: null, quickPromptHandoffs: [handoff] });
  const close = dependencies.openConversations.close;
  dependencies.openConversations.close = async (ids) => {
    await close(ids);
    dependencies.projects.update(project.id, {
      agentSessionId: 'ses_first',
      quickPromptHandoffs: [{ ...handoff, transcript: null, deliveredSessionId: 'ses_first' }],
    });
  };
  return scenario;
}

async function setUpMoveScenario({
  confirmDeleteOld = true,
  failMoveSession = false,
  failSetup = false,
  queued = [],
}: {
  confirmDeleteOld?: boolean;
  failMoveSession?: boolean;
  failSetup?: boolean;
  queued?: DevaimRequestKind[];
}) {
  const root = createTemporaryDirectory();
  const firstRoot = path.join(root, 'first');
  fs.mkdirSync(firstRoot, { recursive: true });
  const firstRepo = createDemoRepository(firstRoot);
  const secondRoot = path.join(root, 'second');
  fs.mkdirSync(secondRoot, { recursive: true });
  const secondOrigin = path.join(secondRoot, 'github.com', 'acme', 'second.git');
  const secondRepoPath = path.join(secondRoot, 'second');
  const secondWorktreeDir = path.join(secondRoot, 'worktrees');
  fs.mkdirSync(secondRepoPath, { recursive: true });
  fs.mkdirSync(path.dirname(secondOrigin), { recursive: true });
  runGit(secondRoot, 'init', '-q', '--bare', secondOrigin);
  runGit(secondRepoPath, 'init', '-q', '-b', 'main');
  runGit(secondRepoPath, 'config', 'user.email', 'test@example.com');
  runGit(secondRepoPath, 'config', 'user.name', 'devaim test');
  runGit(secondRepoPath, 'remote', 'add', 'origin', secondOrigin);
  fs.writeFileSync(path.join(secondRepoPath, 'README.md'), '# second\n');
  runGit(secondRepoPath, 'add', '-A');
  runGit(secondRepoPath, 'commit', '-qm', 'Initial');
  runGit(secondRepoPath, 'push', '-q', 'origin', 'main');

  const settings = createTestSettings(root, {
    repoPath: firstRepo.repoPath,
    worktreeDir: firstRepo.worktreeDir,
    baseBranch: 'dev',
    setupCommand: '',
  });
  const afterAdd = addRepository(
    { settings },
    { path: secondRepoPath, worktreeDir: secondWorktreeDir, baseBranch: 'main', setupCommand: 'echo setup' },
  );
  const secondRepoId = afterAdd.repositories[1]!.id;
  const git = createGitCli();
  const oldWorktreePath = path.join(firstRepo.worktreeDir, '101-old');
  await git.createWorktree({ repoPath: firstRepo.repoPath, worktreePath: oldWorktreePath, branch: 'dev-101-old', baseBranch: 'dev' });
  await git.excludeDevaimDirectory(oldWorktreePath);
  fs.mkdirSync(path.join(oldWorktreePath, '.devaim'), { recursive: true });
  fs.writeFileSync(path.join(oldWorktreePath, '.devaim', 'brief.md'), '# Brief');

  const projects = createTestCollection<Project>(root, 'project');
  const project = generateProject({
    id: 'p1',
    repositoryId: afterAdd.defaultRepositoryId,
    branch: 'dev-101-old',
    worktreePath: oldWorktreePath,
    agentSessionId: 'ses_123',
  });
  projects.insert(project);

  const movedSessions: Array<{ sessionId: string; directory: string; endedAgents: string[] }> = [];
  const setupCommands: Array<{ command: string; cwd: string }> = [];
  const rewrittenBriefs: Project[] = [];
  const restartedTasks: string[] = [];
  const terminals = createRecordingTerminals();
  const openConversations = createClosedConversations();
  const dependencies = {
    settings,
    projects,
    devaimFiles: createDevaimFileStore(),
    devaimWatcher: createRecordingWatcher(),
    worktrees: git,
    system: { fileExists: (filePath: string) => fs.existsSync(filePath) },
    opencode: {
      listQueuedRequests: async () => queued,
      async moveSession(sessionId: string, directory: string) {
        if (failMoveSession) throw new Error('session move failed');
        movedSessions.push({ sessionId, directory, endedAgents: [...openConversations.endedProjectIds] });
      },
    },
    confirmation: createScriptedConfirmation([confirmDeleteOld]),
    terminals,
    openConversations,
    async runSetupCommand(request: { command: string; cwd: string }) {
      if (failSetup) throw new Error('setup failed');
      setupCommands.push(request);
    },
    writeBrief(nextProject: Project) {
      rewrittenBriefs.push(nextProject);
    },
    stopRunningTasks: async () => ['task-1'],
    restartTasks: (taskIds: string[]) => {
      restartedTasks.push(...taskIds);
    },
  };
  return {
    dependencies,
    project,
    secondRepo: { repoPath: secondRepoPath, worktreeDir: secondWorktreeDir },
    secondRepoId,
    movedSessions,
    setupCommands,
    rewrittenBriefs,
    restartedTasks,
    terminals,
  };
}
