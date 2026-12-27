import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { runCommand } from '#main/shared/infrastructure/run-command.ts';
import { UserFacingError } from '#shared/errors.ts';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { createGitCli } from './git-cli.ts';

describe('createGitCli worktree resilience', () => {
  it('detects missing, valid, and broken worktree folders without throwing from fetchUncommittedFiles', async () => {
    const root = createTemporaryDirectory();
    const { repoPath, worktreeDir } = createDemoRepository(root);
    const git = createGitCli();
    const worktreePath = path.join(worktreeDir, 'wt-state');
    await git.createWorktree({ repoPath, worktreePath, branch: 'dev-state', baseBranch: 'dev' });

    assert.deepEqual(await git.fetchWorktreeState({ repoPath, worktreePath: path.join(worktreeDir, 'never-existed') }), {
      kind: 'missing',
    });
    assert.deepEqual(await git.fetchWorktreeState({ repoPath, worktreePath }), { kind: 'worktree', uncommittedFiles: [] });

    fs.writeFileSync(path.join(worktreePath, 'draft.txt'), 'change\n');
    assert.deepEqual(await git.fetchWorktreeState({ repoPath, worktreePath }), {
      kind: 'worktree',
      uncommittedFiles: ['?? draft.txt'],
    });

    // Remove .git/worktrees/<name> while keeping the folder and its .git file
    fs.rmSync(path.join(repoPath, '.git', 'worktrees', 'wt-state'), { recursive: true, force: true });
    assert.deepEqual(await git.fetchUncommittedFiles(worktreePath), []);
    assert.deepEqual(await git.fetchWorktreeState({ repoPath, worktreePath }), { kind: 'not-a-worktree' });

    // Remove .git inside another worktree
    const missingGitFilePath = path.join(worktreeDir, 'wt-no-git');
    await git.createWorktree({ repoPath, worktreePath: missingGitFilePath, branch: 'dev-no-git', baseBranch: 'dev' });
    fs.rmSync(path.join(missingGitFilePath, '.git'));
    assert.deepEqual(await git.fetchUncommittedFiles(missingGitFilePath), []);
    assert.deepEqual(await git.fetchWorktreeState({ repoPath, worktreePath: missingGitFilePath }), { kind: 'not-a-worktree' });
  });

  it('removes a folder whose .git/worktrees metadata was deleted when forced, and refuses when not forced', async () => {
    const root = createTemporaryDirectory();
    const { repoPath, worktreeDir } = createDemoRepository(root);
    const git = createGitCli();
    const worktreePath = path.join(worktreeDir, 'wt-orphaned');
    await git.createWorktree({ repoPath, worktreePath, branch: 'dev-orphaned', baseBranch: 'dev' });
    fs.rmSync(path.join(repoPath, '.git', 'worktrees', 'wt-orphaned'), { recursive: true, force: true });

    await assert.rejects(() => git.deleteWorktree({ repoPath, worktreePath, isForced: false }), /not a git worktree/);
    assert.equal(fs.existsSync(worktreePath), true);

    await git.deleteWorktree({ repoPath, worktreePath, isForced: true });
    assert.equal(fs.existsSync(worktreePath), false);
    assert.equal(runGit(repoPath, 'worktree', 'list').includes('wt-orphaned'), false);
  });

  it('finishes removing leftovers and prunes when git worktree remove fails partway', async () => {
    const root = createTemporaryDirectory();
    const { repoPath, worktreeDir } = createDemoRepository(root);
    const worktreePath = path.join(worktreeDir, 'wt-partial');
    const realGit = (cwd: string, args: string[]) => runCommand('git', args, { cwd });
    const git = createGitCli({
      async runGit(cwd, args) {
        if (args[0] === 'worktree' && args[1] === 'remove') {
          fs.rmSync(path.join(repoPath, '.git', 'worktrees', 'wt-partial'), { recursive: true, force: true });
          fs.rmSync(path.join(worktreePath, 'src', 'invite.ts'), { force: true });
          throw new Error(`error: failed to delete '${worktreePath}': Directory not empty`);
        }
        return realGit(cwd, args);
      },
    });
    await git.createWorktree({ repoPath, worktreePath, branch: 'dev-partial', baseBranch: 'dev' });

    await git.deleteWorktree({ repoPath, worktreePath, isForced: false });

    assert.equal(fs.existsSync(worktreePath), false);
    assert.equal(runGit(repoPath, 'worktree', 'list').includes('wt-partial'), false);
  });

  it('reports the git error and the exact blocking file when a partial failure still cannot be removed', async () => {
    const root = createTemporaryDirectory();
    const { repoPath, worktreeDir } = createDemoRepository(root);
    const git = createGitCli();
    const worktreePath = path.join(worktreeDir, 'wt-blocked');
    await git.createWorktree({ repoPath, worktreePath, branch: 'dev-blocked', baseBranch: 'dev' });
    const blockedDir = path.join(worktreePath, 'src');
    const blockedFile = path.join(blockedDir, 'invite.ts');
    fs.chmodSync(blockedDir, 0o555);
    try {
      const error = await git.deleteWorktree({ repoPath, worktreePath, isForced: true }).catch((caught: unknown) => caught);

      assert.ok(error instanceof UserFacingError);
      assert.equal(error.text.key, 'errors.git.worktreeRemovalBlocked');
      assert.match(String(error.text.params.gitError), /failed to delete/i);
      assert.equal(error.text.params.file, blockedFile);
      assert.match(String(error.text.params.reason), /EACCES|permission denied/i);
      assert.equal(fs.existsSync(blockedFile), true);

      // Restoring permissions lets a retry finish removing the now-untracked folder
      fs.chmodSync(blockedDir, 0o755);
      await git.deleteWorktree({ repoPath, worktreePath, isForced: true });
      assert.equal(fs.existsSync(worktreePath), false);
    } finally {
      if (fs.existsSync(blockedDir)) fs.chmodSync(blockedDir, 0o755);
    }
  });

  it('refuses to delete the main repository folder or a locked worktree', async () => {
    const root = createTemporaryDirectory();
    const { repoPath, worktreeDir } = createDemoRepository(root);
    const git = createGitCli();
    const worktreePath = path.join(worktreeDir, 'wt-locked');
    await git.createWorktree({ repoPath, worktreePath, branch: 'dev-locked', baseBranch: 'dev' });
    runGit(repoPath, 'worktree', 'lock', worktreePath);

    await assert.rejects(() => git.deleteWorktree({ repoPath, worktreePath: repoPath, isForced: true }), /Refusing to remove/);
    await assert.rejects(() => git.deleteWorktree({ repoPath, worktreePath, isForced: true }), /cannot remove a locked working tree/);
    assert.equal(fs.existsSync(worktreePath), true);
  });
});

describe('the branch that a worktree is on', () => {
  function createWorktree(): string {
    const { repoPath } = createDemoRepository(createTemporaryDirectory());
    runGit(repoPath, 'switch', '--create', 'dev-1');
    return repoPath;
  }

  it('is the one that git has now, even when a tag has the same name', async () => {
    const worktreePath = createWorktree();
    runGit(worktreePath, 'branch', '--move', 'feat/renamed');
    runGit(worktreePath, 'tag', 'feat/renamed');

    const branch = await createGitCli().fetchCurrentBranch(worktreePath);

    assert.equal(branch, 'feat/renamed');
  });

  it('is not known on no branch, nor once the worktree is gone', async () => {
    const worktreePath = createWorktree();
    runGit(worktreePath, 'switch', '--detach');

    const branches = [await createGitCli().fetchCurrentBranch(worktreePath), await createGitCli().fetchCurrentBranch('/worktrees/gone')];

    assert.deepEqual(branches, [null, null]);
  });
});
