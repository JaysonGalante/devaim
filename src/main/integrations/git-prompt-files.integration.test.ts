import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { createGitPromptFiles } from './git-prompt-files.ts';

describe('the file reads of quick prompts', () => {
  it('pins repository reads to the fetched base and leaves the checkout and its changes where they are', async () => {
    const origin = createTemporaryDirectory();
    const directory = createTemporaryDirectory();
    runGit(origin, 'init', '-b', 'main');
    writeAndCommit(origin, 'first-base');
    runGit(directory, 'clone', origin, '.');
    runGit(directory, 'switch', '-c', 'other');
    writeAndCommit(origin, 'second-base');
    fs.writeFileSync(path.join(directory, 'example.ts'), 'dirty worktree');
    runGit(directory, 'config', 'submodule.recurse', 'true');
    runGit(directory, 'config', '--add', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/extra/*');
    runGit(directory, 'config', 'color.ui', 'always');
    const repository = { id: 'example', path: directory, worktreeDir: directory, baseBranch: 'main', setupCommand: '' };
    const git = createGitPromptFiles();

    const old = await git.resolveBase(repository, false);
    const commit = await git.resolveBase(repository, true);
    const snapshot = { directory, kind: 'commit' as const, commit };
    const worktree = { directory, kind: 'worktree' as const };

    assert.notEqual(old, commit);
    assert.deepEqual(await git.list(snapshot, 'example', 1), ['example.ts']);
    assert.deepEqual(await git.search(snapshot, 'second-base', 1), ['example.ts']);
    assert.deepEqual(await git.search(snapshot, 'dirty worktree', 1), []);
    assert.deepEqual(await git.search(worktree, 'dirty worktree', 1), ['example.ts']);
    assert.equal(await git.hasCommit(directory, commit), true);
    assert.equal(await git.read(snapshot, 'example.ts'), 'second-base');
    await assert.rejects(git.read(snapshot, 'missing.txt'), { message: 'errors.quickPrompts.fileMissing' });
    assert.equal(await git.read({ ...snapshot, commit: old }, 'example.ts'), 'first-base');
    assert.equal(await git.read(worktree, 'example.ts'), 'dirty worktree');
    assert.match(await git.history(snapshot, null, 1), /second-base/);
    assert.equal(runGit(directory, 'branch', '--show-current').trim(), 'other');
    assert.equal(runGit(directory, 'rev-parse', 'main').trim(), old);
    assert.equal(runGit(directory, 'for-each-ref', 'refs/remotes/extra'), '');
  });

  it('counts only files on disk in a sparse worktree, including local files marked skip-worktree', async () => {
    const { repoPath: directory } = createDemoRepository(createTemporaryDirectory());
    fs.mkdirSync(path.join(directory, 'archive'));
    fs.writeFileSync(path.join(directory, 'archive/old.ts'), 'old');
    runGit(directory, 'add', 'archive');
    runGit(directory, 'commit', '-qm', 'Archive');
    const commit = runGit(directory, 'rev-parse', 'HEAD').trim();
    runGit(directory, 'sparse-checkout', 'set', '--cone', 'src');
    const git = createGitPromptFiles();
    const worktree = { kind: 'worktree' as const, directory };

    const current = await git.list(worktree, '.ts', 1);
    const pinned = await git.list({ kind: 'commit', directory, commit }, '.ts', 2);

    assert.deepEqual(current, ['src/invite.ts']);
    assert.deepEqual(pinned, ['archive/old.ts', 'src/invite.ts']);

    // Outside sparse checkout a local file can also carry the skip-worktree flag.
    runGit(directory, 'sparse-checkout', 'disable');
    runGit(directory, 'update-index', '--skip-worktree', 'archive/old.ts');
    assert.deepEqual(await git.list(worktree, '.ts', 2), pinned);
  });

  it('skips links and submodules before limiting a pinned list and keeps executable files', async () => {
    const { repoPath: directory } = createDemoRepository(createTemporaryDirectory());
    const blob = runGit(directory, 'rev-parse', 'HEAD:src/invite.ts').trim();
    const parent = runGit(directory, 'rev-parse', 'HEAD').trim();
    runGit(directory, 'update-index', '--add', '--cacheinfo', '120000', blob, 'alias.ts');
    runGit(directory, 'update-index', '--add', '--cacheinfo', '160000', parent, 'module.ts');
    runGit(directory, 'update-index', '--add', '--cacheinfo', '100755', blob, 'run tests.ts');
    runGit(directory, 'commit', '-qm', 'Add a link, a submodule and an executable');
    const commit = runGit(directory, 'rev-parse', 'HEAD').trim();
    const source = { directory, kind: 'commit' as const, commit };
    const git = createGitPromptFiles();

    const files = await git.list(source, '.ts', 2);

    assert.deepEqual(files, ['run tests.ts', 'src/invite.ts']);
    assert.match(await git.read(source, 'run tests.ts'), /inviteUsers/);
    await assert.rejects(git.read(source, 'alias.ts'), { message: 'errors.quickPrompts.fileNotText' });
    await assert.rejects(git.read(source, 'module.ts'), { message: 'errors.quickPrompts.fileNotText' });
  });

  it(
    'reports an incomplete listing when Git skips an unreadable directory',
    { skip: process.getuid?.() === 0 || process.platform === 'win32' },
    async () => {
      const { repoPath: directory } = createDemoRepository(createTemporaryDirectory());
      const folder = path.join(directory, 'local');
      fs.mkdirSync(folder);
      fs.writeFileSync(path.join(folder, 'second.txt'), 'second');
      fs.writeFileSync(path.join(directory, 'first.txt'), 'first');
      const git = createGitPromptFiles();
      const source = { directory, kind: 'worktree' as const };

      fs.chmodSync(folder, 0);
      try {
        await assert.rejects(git.list(source, '.txt', 2), { message: 'errors.quickPrompts.listIncomplete' });
        await assert.rejects(git.list(source, 'second', 2), { message: 'errors.quickPrompts.listIncomplete' });
      } finally {
        fs.chmodSync(folder, 0o755);
      }

      assert.deepEqual(await git.list(source, '.txt', 2), ['first.txt', 'local/second.txt']);
    },
  );

  it('matches literal whitespace in both the worktree and the pinned snapshot', async () => {
    const { repoPath: directory } = createDemoRepository(createTemporaryDirectory());
    fs.writeFileSync(path.join(directory, 'example.ts'), '\treturn rows;\n');
    runGit(directory, 'add', 'example.ts');
    runGit(directory, 'commit', '-qm', 'Use a tab');
    const commit = runGit(directory, 'rev-parse', 'HEAD').trim();
    const git = createGitPromptFiles();

    const current = await git.search({ directory, kind: 'worktree' }, '\t', 2);
    const pinned = await git.search({ directory, kind: 'commit', commit }, '\t', 2);

    assert.deepEqual(current, ['example.ts']);
    assert.deepEqual(pinned, ['example.ts']);
    assert.deepEqual(await git.search({ directory, kind: 'worktree' }, '  ', 2), ['src/invite.ts']);
    assert.deepEqual(await git.search({ directory, kind: 'worktree' }, '', 2), []);
  });

  it('searches ignored tracked files on disk without including ignored local files', async () => {
    const { repoPath: directory } = createDemoRepository(createTemporaryDirectory());
    const file = 'config.example.json';
    fs.writeFileSync(path.join(directory, file), 'stagedLimit');
    runGit(directory, 'add', file);
    runGit(directory, 'update-index', '--skip-worktree', file);
    fs.writeFileSync(path.join(directory, file), 'inviteLimit');
    fs.writeFileSync(path.join(directory, 'config.local.json'), 'inviteLimit');
    fs.writeFileSync(path.join(directory, 'new.json'), 'inviteLimit');
    fs.writeFileSync(path.join(directory, '.gitignore'), 'config.*.json\n');
    const git = createGitPromptFiles();
    const source = { directory, kind: 'worktree' as const };

    const matches = await git.search(source, 'inviteLimit', 10);

    assert.deepEqual(matches, [file, 'new.json']);
    assert.deepEqual(await git.search(source, 'stagedLimit', 10), []);
    assert.deepEqual(await git.search(source, 'inviteLimit', 1), [file]);
  });

  it('searches a long list of tracked files in an ignored folder without losing later matches', async () => {
    const { repoPath: directory } = createDemoRepository(createTemporaryDirectory());
    const paths = Array.from({ length: 240 }, (_, index) => `reports/${String(index).padStart(3, '0')}-${'r'.repeat(100)}.txt`);
    fs.mkdirSync(path.join(directory, 'reports'));
    for (const file of paths) fs.writeFileSync(path.join(directory, file), 'inviteLimit');
    runGit(directory, 'add', 'reports');
    fs.writeFileSync(path.join(directory, 'reports/local.txt'), 'inviteLimit');
    fs.writeFileSync(path.join(directory, '.gitignore'), 'reports/\n');
    const git = createGitPromptFiles();

    const matches = await git.search({ directory, kind: 'worktree' }, 'inviteLimit', paths.length + 1);

    assert.deepEqual(matches, paths);
  });

  it('uses the pinned attributes for searches despite local changes to binary file rules', async () => {
    const { repoPath: directory } = createDemoRepository(createTemporaryDirectory());
    fs.writeFileSync(path.join(directory, 'example.json'), 'inviteLimit');
    fs.writeFileSync(path.join(directory, 'private.json'), 'inviteLimit');
    fs.writeFileSync(path.join(directory, '.gitattributes'), 'private.json -diff\n');
    runGit(directory, 'add', '.gitattributes', 'example.json', 'private.json');
    runGit(directory, 'commit', '-qm', 'Treat the private file as binary');
    const commit = runGit(directory, 'rev-parse', 'HEAD').trim();
    fs.writeFileSync(path.join(directory, '.gitattributes'), 'example.json -diff\n');
    const git = createGitPromptFiles();

    const pinned = await git.search({ directory, kind: 'commit', commit }, 'inviteLimit', 10);
    const current = await git.search({ directory, kind: 'worktree' }, 'inviteLimit', 10);

    assert.deepEqual(pinned, ['example.json']);
    assert.deepEqual(current, ['private.json']);
  });

  it(
    'reports an incomplete worktree search even when another readable file matched',
    { skip: process.getuid?.() === 0 || process.platform === 'win32' },
    async () => {
      const { repoPath: directory } = createDemoRepository(createTemporaryDirectory());
      fs.writeFileSync(path.join(directory, 'available.txt'), 'inviteLimit');
      fs.writeFileSync(path.join(directory, 'unreadable.txt'), 'inviteLimit', { mode: 0 });
      const git = createGitPromptFiles();

      await assert.rejects(git.search({ directory, kind: 'worktree' }, 'inviteLimit', 1), {
        message: 'errors.quickPrompts.searchIncomplete',
      });
    },
  );

  it('rejects a multiline literal instead of matching any of its lines', async () => {
    const { repoPath: directory } = createDemoRepository(createTemporaryDirectory());
    const commit = runGit(directory, 'rev-parse', 'HEAD').trim();
    const git = createGitPromptFiles();
    const query = 'return rows;\n  neverExists();';
    const error = { message: 'errors.quickPrompts.searchSingleLine' };

    await assert.rejects(git.search({ kind: 'worktree', directory }, query, 1), error);
    await assert.rejects(git.search({ kind: 'commit', directory, commit }, query, 1), error);
  });

  it('reports a snapshot whose blob is no longer available locally', async () => {
    const directory = createTemporaryDirectory();
    runGit(directory, 'init', '-b', 'main');
    fs.writeFileSync(path.join(directory, 'available.ts'), 'stored-and-readable');
    runGit(directory, 'add', 'available.ts');
    writeAndCommit(directory, 'stored-only-locally');
    const commit = runGit(directory, 'rev-parse', 'HEAD').trim();
    const blob = runGit(directory, 'rev-parse', 'HEAD:example.ts').trim();
    fs.unlinkSync(path.join(directory, '.git', 'objects', blob.slice(0, 2), blob.slice(2)));
    const git = createGitPromptFiles();

    await assert.rejects(() => git.read({ kind: 'commit', directory, commit }, 'example.ts'), {
      message: 'errors.quickPrompts.localObjectUnavailable',
    });
    await assert.rejects(git.search({ kind: 'commit', directory, commit }, 'stored', 1), {
      message: 'errors.quickPrompts.searchIncomplete',
    });
    await assert.rejects(git.search({ kind: 'commit', directory, commit }, 'no matches', 1), {
      message: 'errors.quickPrompts.searchIncomplete',
    });
  });

  it('requires the repository root before fetching or reading the configured snapshot', async (t) => {
    const root = createTemporaryDirectory();
    runGit(root, 'init', '-b', 'main');
    const directory = path.join(root, 'package');
    fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory, 'example.ts'), 'the package file');
    runGit(root, 'add', 'package/example.ts');
    writeAndCommit(root, 'the root file');
    const commit = runGit(root, 'rev-parse', 'HEAD').trim();
    const repository = { id: 'example', path: directory, worktreeDir: root, baseBranch: 'main', setupCommand: '' };
    const fetch = t.mock.fn(async () => '');
    const git = createGitPromptFiles(undefined, fetch);

    await assert.rejects(git.resolveBase(repository, true), { message: 'errors.quickPrompts.repositoryRootRequired' });
    assert.equal(fetch.mock.callCount(), 0);
    assert.equal(await git.hasCommit(directory, commit), false);
    assert.equal(await git.read({ kind: 'commit', directory: root, commit }, 'package/example.ts'), 'the package file');
  });

  it('blocks reads outside the worktree and through a link', { skip: process.platform === 'win32' }, async () => {
    const { repoPath: directory } = createDemoRepository(createTemporaryDirectory());
    const outside = path.join(createTemporaryDirectory(), 'unrelated.txt');
    fs.writeFileSync(outside, 'unrelated');
    fs.symlinkSync(outside, path.join(directory, 'link.txt'));
    fs.renameSync(path.join(directory, 'src'), path.join(path.dirname(outside), 'src'));
    fs.symlinkSync(path.join(path.dirname(outside), 'src'), path.join(directory, 'src'));
    const git = createGitPromptFiles();
    const source = { directory, kind: 'worktree' as const };

    assert.deepEqual(await git.list(source, 'link.txt', 1), []);
    assert.deepEqual(await git.list(source, 'src/invite.ts', 1), []);
    await assert.rejects(() => git.read(source, '../unrelated.txt'), { message: 'errors.quickPrompts.fileOutsideContext' });
    await assert.rejects(() => git.read(source, 'link.txt'), { message: 'errors.quickPrompts.fileOutsideContext' });
    await assert.rejects(() => git.read(source, 'src/invite.ts'), { message: 'errors.quickPrompts.fileOutsideContext' });
  });

  it('only reads the project ticket copy from inside its worktree', { skip: process.platform === 'win32' }, async () => {
    const directory = createTemporaryDirectory();
    const cache = path.join(directory, '.devaim');
    const external = createTemporaryDirectory();
    fs.writeFileSync(path.join(external, 'issue.md'), 'A separate project');
    const files = createGitPromptFiles();

    assert.equal(await files.readTicketCopy(directory), null);
    fs.symlinkSync(external, cache);
    await assert.rejects(() => files.readTicketCopy(directory), { message: 'errors.quickPrompts.fileOutsideContext' });
    fs.unlinkSync(cache);
    fs.mkdirSync(cache);
    fs.writeFileSync(path.join(cache, 'issue.md'), 'The attached project');
    assert.equal(await files.readTicketCopy(directory), 'The attached project');
  });
});

function writeAndCommit(directory: string, content: string): void {
  fs.writeFileSync(path.join(directory, 'example.ts'), content);
  runGit(directory, 'add', 'example.ts');
  runGit(directory, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', content);
}
