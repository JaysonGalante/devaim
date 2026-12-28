import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fetchGitTree } from '#main/git/application/fetch-git-tree.ts';
import { createGitCli } from '#main/integrations/git-cli.ts';
import { addRepository } from '#main/settings/application/manage-repositories.ts';
import type { Project } from '#shared/contract';
import { createScriptedConfirmation, createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { itParam } from '#test-support/it-param.ts';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { createDevaimFileStore } from '../infrastructure/devaim-files.ts';
import {
  handleAgentSessionMoved,
  handleDevaimFileTrackedBranches,
  offerExtraBranchesCleanup,
  removeTrackedBranch,
  syncTrackedBranchesFromFile,
} from './tracked-branches.ts';

describe('handleDevaimFileTrackedBranches', () => {
  itParam(
    'follows ${value.expected} once ${value.fileName} changes',
    [
      { fileName: 'branches.json', expected: ['dev-side'] },
      { fileName: 'dri-status.json', expected: [] },
    ],
    async ({ fileName, expected }) => {
      const root = createTemporaryDirectory();
      const projects = createTestCollection<Project>(root, 'project');
      projects.insert(generateProject({ id: 'p1', worktreePath: '/worktrees/main' }));
      const dependencies = {
        ...{ settings: createTestSettings(root), projects, devaimFiles: createDevaimFileStore(), notify: () => {} },
        worktrees: { inspectWorktree: async () => null },
      } as unknown as Parameters<typeof handleDevaimFileTrackedBranches>[0];
      const content = JSON.stringify({ branches: [{ branch: 'dev-side', worktreePath: '/worktrees/side' }] });

      await handleDevaimFileTrackedBranches(dependencies, { projectId: 'p1', fileName, content });

      assert.deepEqual(
        (projects.fetch('p1').branches ?? []).map(({ branch }) => branch),
        expected,
      );
    },
  );
});

describe('tracked branches workflow', () => {
  it('tracks branches written to .devaim/branches.json and session.moved events while keeping the project folder', async () => {
    const root = createTemporaryDirectory();
    const firstRoot = path.join(root, 'first');
    fs.mkdirSync(firstRoot, { recursive: true });
    const firstRepo = createDemoRepository(firstRoot);
    const secondRoot = path.join(root, 'second');
    fs.mkdirSync(secondRoot, { recursive: true });
    const secondOrigin = path.join(secondRoot, 'github.com', 'acme', 'second.git');
    const secondRepoPath = path.join(secondRoot, 'second');
    const secondWorktreeDir = path.join(secondRoot, 'second-wt');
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

    const settings = createTestSettings(root, { repoPath: firstRepo.repoPath, worktreeDir: firstRepo.worktreeDir, baseBranch: 'dev' });
    const afterAdd = addRepository(
      { settings },
      { path: secondRepoPath, worktreeDir: secondWorktreeDir, baseBranch: 'main', setupCommand: '' },
    );
    const secondRepoId = afterAdd.repositories[1]!.id;

    const git = createGitCli();
    const primaryWt = path.join(firstRepo.worktreeDir, 'primary');
    const sideWt = path.join(firstRepo.worktreeDir, 'side');
    const secondWt = path.join(secondWorktreeDir, 'cross');
    await git.createWorktree({ repoPath: firstRepo.repoPath, worktreePath: primaryWt, branch: 'dev-primary', baseBranch: 'dev' });
    await git.excludeDevaimDirectory(primaryWt);
    await git.createWorktree({ repoPath: firstRepo.repoPath, worktreePath: sideWt, branch: 'dev-side', baseBranch: 'dev' });
    await git.createWorktree({ repoPath: secondRepoPath, worktreePath: secondWt, branch: 'main-cross', baseBranch: 'main' });

    const projects = createTestCollection<Project>(root, 'project');
    const project = generateProject({
      id: 'p1',
      repositoryId: afterAdd.defaultRepositoryId,
      branch: 'dev-primary',
      worktreePath: primaryWt,
    });
    projects.insert(project);

    const system = {
      fileExists: (filePath: string) => fs.existsSync(filePath),
      realPath: (filePath: string) => (fs.existsSync(filePath) ? fs.realpathSync(filePath) : path.resolve(filePath)),
    };
    const deps = {
      settings,
      projects,
      devaimFiles: createDevaimFileStore(),
      worktrees: git,
      system,
      notify: () => {},
    };

    // 1. Agent writes .devaim/branches.json with side-by-side branch and a gone branch
    const goneWt = path.join(firstRepo.worktreeDir, 'gone-by-hand');
    await syncTrackedBranchesFromFile(
      deps,
      project.id,
      JSON.stringify({
        branches: [
          { branch: 'dev-side', worktreePath: sideWt },
          { branch: 'dev-gone', worktreePath: goneWt },
        ],
      }),
    );

    // 2. Agent emits session.moved to the second repository worktree
    const moved = await handleAgentSessionMoved(deps, project.id, secondWt);
    assert.equal(moved?.worktreePath, primaryWt);
    const crossEntry = moved?.branches?.find((b) => b.branch === 'main-cross');
    assert.equal(crossEntry?.repositoryId, secondRepoId);
    assert.equal(crossEntry?.isAgentActive, true);

    // 3. Git tree shows both repositories, side-by-side branches, active badge, and gone badge
    const tree = await fetchGitTree(
      {
        settings,
        git,
        github: {
          async fetchRepoName(repoPath) {
            return repoPath === secondRepoPath ? 'acme/second' : 'acme/demo';
          },
          async listMyOpenPullRequests() {
            return [];
          },
        },
        system,
      },
      projects.fetch(project.id),
    );
    assert.equal(tree.groups.length, 2);
    assert.deepEqual(
      tree.groups[0]!.roots.map((n) => ({ branch: n.branch, isGone: n.isGone })),
      [
        { branch: 'dev-primary', isGone: false },
        { branch: 'dev-side', isGone: false },
        { branch: 'dev-gone', isGone: true },
      ],
    );
    assert.equal(tree.groups[1]!.repo, 'acme/second');
    assert.equal(tree.groups[1]!.roots[0]?.isAgentActive, true);

    // 4. Removing gone branch takes it off the list
    const afterRemove = removeTrackedBranch(deps, project.id, goneWt);
    assert.equal(
      afterRemove.branches?.some((b) => b.worktreePath === goneWt),
      false,
    );

    // 5. Cleanup on delete/move keeps dirty extra branch, refuses main clone/base branch, and deletes clean pushed extra branch
    fs.writeFileSync(path.join(sideWt, 'dirty.txt'), 'uncommitted\n');
    projects.update(project.id, {
      branches: [
        ...(projects.fetch(project.id).branches ?? []),
        { branch: 'dev', worktreePath: firstRepo.repoPath, repositoryId: afterAdd.defaultRepositoryId },
      ],
    });
    const cleanup = await offerExtraBranchesCleanup(
      { settings, projects, worktrees: git, system, confirmation: createScriptedConfirmation([true]) },
      projects.fetch(project.id),
    );
    assert.deepEqual(cleanup.deletedPaths, [secondWt]);
    assert.equal(cleanup.keptReasons.length, 2);
    assert.equal(fs.existsSync(secondWt), false);
    assert.equal(fs.existsSync(sideWt), true);
    assert.equal(fs.existsSync(firstRepo.repoPath), true);
  });

  it('warns and deletes an extra branch folder whose .git/worktrees metadata was removed, keeping branches with unpushed commits', async () => {
    const root = createTemporaryDirectory();
    const repo = createDemoRepository(root);
    const settings = createTestSettings(root, { repoPath: repo.repoPath, worktreeDir: repo.worktreeDir, baseBranch: 'dev' });
    const git = createGitCli();
    const primaryWt = path.join(repo.worktreeDir, 'primary');
    const orphanedPushedWt = path.join(repo.worktreeDir, 'orphaned-pushed');
    const orphanedUnpushedWt = path.join(repo.worktreeDir, 'orphaned-unpushed');
    await git.createWorktree({ repoPath: repo.repoPath, worktreePath: primaryWt, branch: 'dev-primary', baseBranch: 'dev' });
    await git.createWorktree({ repoPath: repo.repoPath, worktreePath: orphanedPushedWt, branch: 'dev-orphaned-pushed', baseBranch: 'dev' });
    await git.createWorktree({
      repoPath: repo.repoPath,
      worktreePath: orphanedUnpushedWt,
      branch: 'dev-orphaned-unpushed',
      baseBranch: 'dev',
    });

    // Add a local unpushed commit on dev-orphaned-unpushed before removing its worktree metadata
    fs.writeFileSync(path.join(orphanedUnpushedWt, 'local.txt'), 'unpushed\n');
    runGit(orphanedUnpushedWt, 'add', 'local.txt');
    runGit(orphanedUnpushedWt, 'commit', '-qm', 'Local work');

    fs.rmSync(path.join(repo.repoPath, '.git', 'worktrees', 'orphaned-pushed'), { recursive: true, force: true });
    fs.rmSync(path.join(repo.repoPath, '.git', 'worktrees', 'orphaned-unpushed'), { recursive: true, force: true });

    const projects = createTestCollection<Project>(root, 'project');
    const project = generateProject({
      id: 'p-orphaned',
      repositoryId: settings.fetch().defaultRepositoryId,
      branch: 'dev-primary',
      worktreePath: primaryWt,
      branches: [
        { branch: 'dev-orphaned-pushed', worktreePath: orphanedPushedWt, repositoryId: settings.fetch().defaultRepositoryId },
        { branch: 'dev-orphaned-unpushed', worktreePath: orphanedUnpushedWt, repositoryId: settings.fetch().defaultRepositoryId },
      ],
    });
    projects.insert(project);

    const system = {
      fileExists: (filePath: string) => fs.existsSync(filePath),
      realPath: (filePath: string) => (fs.existsSync(filePath) ? fs.realpathSync(filePath) : path.resolve(filePath)),
    };
    const confirmation = createScriptedConfirmation([true]);
    const cleanup = await offerExtraBranchesCleanup({ settings, projects, worktrees: git, system, confirmation }, project);

    assert.equal(confirmation.requests[0]?.message.key, 'projects.branches.deleteUntrackedExtrasConfirmMany');
    assert.deepEqual(cleanup.deletedPaths.sort(), [orphanedPushedWt, orphanedUnpushedWt].sort());
    assert.equal(fs.existsSync(orphanedPushedWt), false);
    assert.equal(fs.existsSync(orphanedUnpushedWt), false);
    assert.equal(runGit(repo.repoPath, 'branch', '--list', 'dev-orphaned-pushed').trim(), '');
    assert.equal(runGit(repo.repoPath, 'branch', '--list', 'dev-orphaned-unpushed').trim(), 'dev-orphaned-unpushed');
  });

  it('reports the git error and blocking file when deleting an extra branch worktree is blocked', async () => {
    const root = createTemporaryDirectory();
    const repo = createDemoRepository(root);
    const settings = createTestSettings(root, { repoPath: repo.repoPath, worktreeDir: repo.worktreeDir, baseBranch: 'dev' });
    const git = createGitCli();
    const primaryWt = path.join(repo.worktreeDir, 'primary');
    const blockedWt = path.join(repo.worktreeDir, 'blocked-extra');
    await git.createWorktree({ repoPath: repo.repoPath, worktreePath: primaryWt, branch: 'dev-primary', baseBranch: 'dev' });
    await git.createWorktree({ repoPath: repo.repoPath, worktreePath: blockedWt, branch: 'dev-blocked-extra', baseBranch: 'dev' });

    const projects = createTestCollection<Project>(root, 'project');
    const project = generateProject({
      id: 'p-blocked',
      repositoryId: settings.fetch().defaultRepositoryId,
      branch: 'dev-primary',
      worktreePath: primaryWt,
      branches: [{ branch: 'dev-blocked-extra', worktreePath: blockedWt, repositoryId: settings.fetch().defaultRepositoryId }],
    });
    projects.insert(project);

    const system = {
      fileExists: (filePath: string) => fs.existsSync(filePath),
      realPath: (filePath: string) => (fs.existsSync(filePath) ? fs.realpathSync(filePath) : path.resolve(filePath)),
    };
    const blockedDir = path.join(blockedWt, 'src');
    const blockedFile = path.join(blockedDir, 'invite.ts');
    fs.chmodSync(blockedDir, 0o555);
    try {
      const cleanup = await offerExtraBranchesCleanup(
        { settings, projects, worktrees: git, system, confirmation: createScriptedConfirmation([true]) },
        project,
      );

      assert.deepEqual(cleanup.deletedPaths, []);
      assert.equal(cleanup.keptReasons.length, 1);
      assert.equal(cleanup.keptReasons[0]?.key, 'projects.branches.keptDeleteFailed');
      const errorParam = cleanup.keptReasons[0]?.params.error as { key: string; params: Record<string, unknown> };
      assert.equal(errorParam.key, 'errors.git.worktreeRemovalBlocked');
      assert.equal(errorParam.params.file, blockedFile);
      assert.match(String(errorParam.params.gitError), /failed to delete/i);
    } finally {
      if (fs.existsSync(blockedDir)) fs.chmodSync(blockedDir, 0o755);
    }
  });
});
