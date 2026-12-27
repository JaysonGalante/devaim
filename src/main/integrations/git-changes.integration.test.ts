import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { ChangedFile, DiffScope } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { itParam } from '#test-support/it-param.ts';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { createGitChanges } from './git-changes.ts';
import { createGitCli } from './git-cli.ts';

const COMMITTED: DiffScope = { kind: 'committed' };
const UNCOMMITTED: DiffScope = { kind: 'uncommitted' };

// A worktree on a branch of its own, started from origin/dev, as devaim creates it.
async function createBranch({ files = {} }: { files?: Record<string, string> } = {}) {
  const { repoPath, worktreeDir } = createDemoRepository(createTemporaryDirectory());
  writeFiles(repoPath, files);
  if (Object.keys(files).length > 0) commit(repoPath, 'base files');
  runGit(repoPath, 'push', '-q', 'origin', 'dev');
  const worktreePath = path.join(worktreeDir, 'feature');
  await createGitCli().createWorktree({ repoPath, worktreePath, branch: 'dev-feature', baseBranch: 'dev' });
  return { repoPath, worktreePath, changes: createGitChanges() };
}

function writeFiles(directory: string, files: Record<string, string>): void {
  for (const [filePath, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, filePath)), { recursive: true });
    fs.writeFileSync(path.join(directory, filePath), content);
  }
}

function commit(directory: string, subject: string): string {
  runGit(directory, 'add', '-A');
  runGit(directory, 'commit', '-q', '--no-verify', '-m', subject);
  return runGit(directory, 'rev-parse', 'HEAD').trim();
}

const describeFile = ({ path: filePath, status, lines }: ChangedFile) =>
  `${status} ${filePath}${lines ? ` +${lines.added} -${lines.removed}` : ''}`;

// The lines of a diff from its first hunk on.
const readHunks = (diff: string) => diff.slice(diff.indexOf('@@'));

describe('the changes of a branch', () => {
  it('tells the files not committed yet from those that the commits of the branch change', async () => {
    const { worktreePath, changes } = await createBranch({ files: { 'one.ts': 'a\nb\nc\n', 'two.ts': 'a\n' } });
    writeFiles(worktreePath, { 'one.ts': 'a\nB\nc\n', 'three.ts': 'new\n' });
    commit(worktreePath, 'feat: first');
    writeFiles(worktreePath, { 'one.ts': 'a\nB\nc\nd\n', 'draft.ts': 'draft\n' });
    fs.rmSync(path.join(worktreePath, 'two.ts'));

    const { baseBranch, uncommitted, committed } = await changes.fetchChanges(worktreePath, 'dev');

    assert.deepEqual(
      { baseBranch, uncommitted: uncommitted.map(describeFile), committed: committed?.files.map(describeFile) },
      {
        baseBranch: 'dev',
        uncommitted: ['M one.ts +1 -0', 'D two.ts +0 -1', 'U draft.ts'],
        committed: ['M one.ts +1 -1', 'A three.ts +1 -0'],
      },
    );
  });

  it('lists the commits of the branch, newest last, each with its own files', async () => {
    const { worktreePath, changes } = await createBranch({ files: { 'one.ts': 'a\n' } });
    writeFiles(worktreePath, { 'one.ts': 'a\nb\n' });
    const first = commit(worktreePath, 'feat: "first"  — é');
    writeFiles(worktreePath, { 'one.ts': 'a\n', 'two.ts': 'x\ny\n' });
    const second = commit(worktreePath, 'feat: second\n\nThe body does not show.');

    const { committed } = await changes.fetchChanges(worktreePath, 'dev');

    assert.deepEqual(
      committed?.commits.map(({ files, authoredAt, committedAt, ...fields }) => ({
        ...fields,
        isDated: [authoredAt, committedAt].every((date) => Math.abs(Date.now() - Date.parse(date)) < 60_000),
        files: files.map(describeFile),
      })),
      [
        { hash: first, subject: 'feat: "first"  — é', files: ['M one.ts +1 -0'] },
        { hash: second, subject: 'feat: second', files: ['M one.ts +0 -1', 'A two.ts +2 -0'] },
      ].map((expected) => ({ ...expected, shortHash: expected.hash.slice(0, 7), author: 'devaim test', isDated: true })),
    );
  });

  it('tells when a commit was first written, which an amend keeps, and when it was written again', async () => {
    const { worktreePath, changes } = await createBranch();
    writeFiles(worktreePath, { 'one.ts': 'a\n' });
    commit(worktreePath, 'feat: one');
    runGit(worktreePath, 'commit', '-q', '--amend', '--no-verify', '--no-edit', '--date', '2026-01-05T10:00:00Z');

    const { committed } = await changes.fetchChanges(worktreePath, 'dev');

    const [amended] = committed?.commits ?? [];
    assert.deepEqual(
      {
        authoredAt: Date.parse(amended?.authoredAt ?? ''),
        isCommittedNow: Math.abs(Date.now() - Date.parse(amended?.committedAt ?? '')) < 60_000,
      },
      { authoredAt: Date.parse('2026-01-05T10:00:00Z'), isCommittedNow: true },
    );
  });

  it('lists a signed commit too, when git is set to check the signatures', async () => {
    const { repoPath, worktreePath, changes } = await createBranch();
    const keyPath = path.join(createTemporaryDirectory(), 'key');
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', keyPath]);
    for (const [name, value] of [
      ['gpg.format', 'ssh'],
      ['user.signingkey', `${keyPath}.pub`],
      ['log.showSignature', 'true'],
    ] as const) {
      runGit(repoPath, 'config', name, value);
    }
    writeFiles(worktreePath, { 'one.ts': 'a\n' });
    runGit(worktreePath, 'add', '-A');
    runGit(worktreePath, 'commit', '-q', '-S', '--no-verify', '-m', 'feat: signed');

    const { committed } = await changes.fetchChanges(worktreePath, 'dev');

    assert.deepEqual(
      committed?.commits.map(({ subject, files }) => ({ subject, files: files.map(describeFile) })),
      [{ subject: 'feat: signed', files: ['A one.ts +1 -0'] }],
    );
  });

  it('has nothing committed on a branch without a commit, even once the base branch goes on', async () => {
    const { repoPath, worktreePath, changes } = await createBranch();
    writeFiles(repoPath, { 'later.ts': 'later\n' });
    commit(repoPath, 'later, on dev');
    runGit(repoPath, 'push', '-q', 'origin', 'dev');

    const { uncommitted, committed } = await changes.fetchChanges(worktreePath, 'dev');

    assert.deepEqual({ uncommitted, committed }, { uncommitted: [], committed: { files: [], commits: [], hasOlderCommits: false } });
  });

  it('leaves out the merge commits, and what the base branch brought', async () => {
    const { repoPath, worktreePath, changes } = await createBranch();
    writeFiles(worktreePath, { 'mine.ts': 'mine\n' });
    commit(worktreePath, 'feat: mine');
    writeFiles(repoPath, { 'theirs.ts': 'theirs\n' });
    commit(repoPath, 'theirs, on dev');
    runGit(repoPath, 'push', '-q', 'origin', 'dev');
    runGit(worktreePath, 'merge', '-q', '--no-edit', 'origin/dev');

    const { committed } = await changes.fetchChanges(worktreePath, 'dev');

    assert.deepEqual(
      { commits: committed?.commits.map(({ subject }) => subject), files: committed?.files.map(describeFile) },
      { commits: ['feat: mine'], files: ['A mine.ts +1 -0'] },
    );
  });

  it('keeps the 300 latest commits, and says that there are older ones', async () => {
    const { worktreePath, changes } = await createBranch();
    const addCommits = (count: number) => {
      for (let index = 0; index < count; index += 1)
        runGit(worktreePath, 'commit', '-q', '--allow-empty', '--no-verify', '-m', `commit ${index}`);
    };
    addCommits(300);
    const full = await changes.fetchChanges(worktreePath, 'dev');
    runGit(worktreePath, 'commit', '-q', '--allow-empty', '--no-verify', '-m', 'the last one');

    const { committed } = await changes.fetchChanges(worktreePath, 'dev');

    assert.deepEqual(
      {
        full: [full.committed?.commits.length, full.committed?.hasOlderCommits],
        cut: [committed?.commits.length, committed?.hasOlderCommits],
        ends: [committed?.commits[0]?.subject, committed?.commits.at(-1)?.subject],
      },
      { full: [300, false], cut: [300, true], ends: ['commit 1', 'the last one'] },
    );
  });

  it('compares with the base branch of origin, even when the one of this computer is late', async () => {
    const { repoPath, worktreePath, changes } = await createBranch();
    writeFiles(repoPath, { 'theirs.ts': 'theirs\n' });
    commit(repoPath, 'theirs, on dev');
    runGit(repoPath, 'push', '-q', 'origin', 'dev');
    runGit(repoPath, 'reset', '-q', '--hard', 'HEAD~1');
    runGit(worktreePath, 'merge', '-q', 'origin/dev');

    const { committed } = await changes.fetchChanges(worktreePath, 'dev');

    assert.deepEqual(committed, { files: [], commits: [], hasOlderCommits: false });
  });

  it('compares with the base branch of this computer when origin has none', async () => {
    const { repoPath, worktreePath, changes } = await createBranch();
    runGit(repoPath, 'update-ref', '-d', 'refs/remotes/origin/dev');
    writeFiles(worktreePath, { 'mine.ts': 'mine\n' });
    commit(worktreePath, 'feat: mine');

    const { committed } = await changes.fetchChanges(worktreePath, 'dev');

    assert.deepEqual(committed?.files.map(describeFile), ['A mine.ts +1 -0']);
  });

  it('still lists the files not committed yet when git does not know the base branch', async () => {
    const { worktreePath, changes } = await createBranch();
    writeFiles(worktreePath, { 'draft.ts': 'draft\n' });

    const { uncommitted, committed } = await changes.fetchChanges(worktreePath, 'gone');

    assert.deepEqual({ uncommitted: uncommitted.map(describeFile), committed }, { uncommitted: ['U draft.ts'], committed: null });
    await assert.rejects(
      changes.fetchDiff(worktreePath, generateChangedFile(), COMMITTED, 'gone'),
      new UserFacingError('errors.git.branchStartNotFound', { branch: 'gone' }),
    );
  });

  it('counts the lines of a file deleted from the index, not those of the new one at the same path', async () => {
    const { worktreePath, changes } = await createBranch({ files: { 'one.ts': 'a\nb\n' } });
    runGit(worktreePath, 'rm', '-q', '--cached', 'one.ts');

    const { uncommitted } = await changes.fetchChanges(worktreePath, 'dev');

    assert.deepEqual(uncommitted.map(describeFile), ['D one.ts +0 -2', 'U one.ts']);
  });

  it('lists each file of a new folder', async () => {
    const { worktreePath, changes } = await createBranch();
    writeFiles(worktreePath, { 'new/one.ts': 'a\n', 'new/two.ts': 'a\n' });

    const { uncommitted } = await changes.fetchChanges(worktreePath, 'dev');

    assert.deepEqual(uncommitted.map(describeFile), ['U new/one.ts', 'U new/two.ts']);
  });

  it('lists the files of a branch that has no commit at all, without their lines', async () => {
    const { worktreePath, changes } = await createBranch();
    runGit(worktreePath, 'checkout', '-q', '--orphan', 'dev-empty');
    runGit(worktreePath, 'rm', '-rqf', '.');
    writeFiles(worktreePath, { 'one.ts': 'a\n', 'two.ts': 'a\n' });
    runGit(worktreePath, 'add', 'one.ts');

    const { uncommitted, committed } = await changes.fetchChanges(worktreePath, 'dev');

    assert.deepEqual({ uncommitted: uncommitted.map(describeFile), committed }, { uncommitted: ['A one.ts', 'U two.ts'], committed: null });
  });

  it('fails outside a git repository, rather than show no change', async () => {
    const directory = createTemporaryDirectory();

    await assert.rejects(createGitChanges().fetchChanges(directory, 'dev'), /not a git repository/);
  });

  it('writes nothing in the index of git, which would block a commit of the agent', async () => {
    const { worktreePath, changes } = await createBranch({ files: { 'one.ts': 'a\n' } });
    const indexPath = runGit(worktreePath, 'rev-parse', '--path-format=absolute', '--git-path', 'index').trim();
    const [before, later] = [fs.statSync(indexPath).ino, new Date(Date.now() + 60_000)];
    fs.utimesSync(path.join(worktreePath, 'one.ts'), later, later);

    await changes.fetchChanges(worktreePath, 'dev');
    const afterRead = fs.statSync(indexPath).ino;
    runGit(worktreePath, 'status');

    assert.deepEqual(
      { isKept: afterRead === before, isWrittenByStatus: fs.statSync(indexPath).ino !== before },
      { isKept: true, isWrittenByStatus: true },
    );
  });
});

describe('the diff of a file', () => {
  it('is that of its group: not committed yet, of the whole branch, or of one commit', async () => {
    const { worktreePath, changes } = await createBranch({ files: { 'one.ts': 'a\n' } });
    writeFiles(worktreePath, { 'one.ts': 'a\nb\n' });
    const first = commit(worktreePath, 'feat: b');
    writeFiles(worktreePath, { 'one.ts': 'a\nb\nc\n' });
    const second = commit(worktreePath, 'feat: c');
    writeFiles(worktreePath, { 'one.ts': 'a\nb\nc\nd\n' });
    const file = generateChangedFile({ path: 'one.ts' });
    const readDiff = async (scope: DiffScope) => readHunks(await changes.fetchDiff(worktreePath, file, scope, 'dev'));

    const diffs = {
      uncommitted: await readDiff(UNCOMMITTED),
      committed: await readDiff(COMMITTED),
      first: await readDiff({ kind: 'commit', hash: first }),
      second: await readDiff({ kind: 'commit', hash: second }),
    };

    assert.deepEqual(diffs, {
      uncommitted: '@@ -1,3 +1,4 @@\n a\n b\n c\n+d\n',
      committed: '@@ -1 +1,3 @@\n a\n+b\n+c\n',
      first: '@@ -1 +1,2 @@\n a\n+b\n',
      second: '@@ -1,2 +1,3 @@\n a\n b\n+c\n',
    });
  });

  itParam(
    'shows a rename as one: ${value.when}',
    [
      { when: 'not committed yet', isCommitted: false },
      { when: 'committed', isCommitted: true },
    ],
    async ({ isCommitted }) => {
      const { worktreePath, changes } = await createBranch({ files: { 'before.ts': 'a\nb\nc\nd\ne\nf\n' } });
      runGit(worktreePath, 'mv', 'before.ts', 'après.ts');
      writeFiles(worktreePath, { 'après.ts': 'a\nb\nc\nd\ne\nF\n' });
      if (isCommitted) commit(worktreePath, 'refactor: rename');

      const { uncommitted, committed } = await changes.fetchChanges(worktreePath, 'dev');
      const file = (isCommitted ? committed?.files : uncommitted)?.[0] ?? generateChangedFile();
      const diff = await changes.fetchDiff(worktreePath, file, isCommitted ? COMMITTED : UNCOMMITTED, 'dev');

      assert.deepEqual(
        { file, isRename: diff.includes('rename from before.ts\nrename to après.ts\n'), hunks: readHunks(diff) },
        {
          file: { path: 'après.ts', status: 'R', isUntracked: false, previousPath: 'before.ts', lines: { added: 1, removed: 1 } },
          isRename: true,
          hunks: '@@ -3,4 +3,4 @@ b\n c\n d\n e\n-f\n+F\n',
        },
      );
    },
  );

  it('shows a rename as one, even when git is set not to look for them', async () => {
    const { repoPath, worktreePath, changes } = await createBranch({ files: { 'before.ts': 'a\nb\nc\nd\ne\nf\n' } });
    runGit(repoPath, 'config', 'status.renames', 'false');
    runGit(worktreePath, 'mv', 'before.ts', 'after.ts');
    fs.appendFileSync(path.join(worktreePath, 'after.ts'), 'g\n');

    const { uncommitted } = await changes.fetchChanges(worktreePath, 'dev');

    assert.deepEqual(uncommitted.map(describeFile), ['R after.ts +1 -0']);
  });

  it('shows every line of a commit that has no parent', async () => {
    const { repoPath, worktreePath, changes } = await createBranch();
    const root = runGit(repoPath, 'rev-list', '--max-parents=0', 'HEAD').trim();

    const diff = await changes.fetchDiff(
      worktreePath,
      generateChangedFile({ path: 'src/invite.ts' }),
      { kind: 'commit', hash: root },
      'dev',
    );

    assert.equal(readHunks(diff).split('\n')[0], '@@ -0,0 +1,3 @@');
  });

  it('shows where a new link leads, even when nothing is there', async () => {
    const { worktreePath, changes } = await createBranch();
    fs.symlinkSync('../elsewhere', path.join(worktreePath, 'link'));

    const diff = await changes.fetchDiff(worktreePath, generateChangedFile({ path: 'link', isUntracked: true }), UNCOMMITTED, 'dev');

    assert.equal(diff, '@@ -0,0 +1 @@\n+../elsewhere\n\\ No newline at end of file\n');
  });

  it('is that of the file alone when its path holds characters that git reads as a pattern', async () => {
    const { worktreePath, changes } = await createBranch({ files: { 'app/[id].ts': '1\n', 'app/i.ts': '1\n' } });
    writeFiles(worktreePath, { 'app/[id].ts': '2\n', 'app/i.ts': '3\n' });

    const diff = await changes.fetchDiff(worktreePath, generateChangedFile({ path: 'app/[id].ts' }), UNCOMMITTED, 'dev');

    assert.equal(diff.match(/^diff --git/gm)?.length, 1);
  });

  it('is the one of git, whatever the settings of git on this computer', async () => {
    const { repoPath, worktreePath, changes } = await createBranch({ files: { 'one.ts': 'a\n', '.gitattributes': '*.ts diff=upper\n' } });
    for (const [name, value] of [
      ['diff.external', 'echo another tool'],
      ['diff.upper.textconv', 'tr a-z A-Z <'],
      ['color.ui', 'always'],
      ['diff.renames', 'false'],
      ['diff.context', '0'],
      ['log.showSignature', 'true'],
    ] as const) {
      runGit(repoPath, 'config', name, value);
    }
    writeFiles(worktreePath, { 'one.ts': 'a\nb\n' });
    const uncommitted = await changes.fetchDiff(worktreePath, generateChangedFile({ path: 'one.ts' }), UNCOMMITTED, 'dev');
    commit(worktreePath, 'feat: b');

    const { committed } = await changes.fetchChanges(worktreePath, 'dev');
    const inBranch = await changes.fetchDiff(worktreePath, generateChangedFile({ path: 'one.ts' }), COMMITTED, 'dev');

    const hunks = '@@ -1 +1,2 @@\n a\n+b\n';
    assert.deepEqual(
      { uncommitted: readHunks(uncommitted), inBranch: readHunks(inBranch), commits: committed?.commits.map(({ subject }) => subject) },
      { uncommitted: hunks, inBranch: hunks, commits: ['feat: b'] },
    );
  });

  it('shows a file that git does not track yet, and cuts a long one after a whole line, when it has several', async () => {
    const { worktreePath, changes } = await createBranch();
    const long = Array.from({ length: 30_000 }, (_, index) => `line ${index}\n`).join('');
    writeFiles(worktreePath, { 'short.ts': 'a\nb', 'long.ts': long, 'minified.ts': 'x'.repeat(300 * 1024) });
    const readNew = (filePath: string) =>
      changes.fetchDiff(worktreePath, generateChangedFile({ path: filePath, status: 'U', isUntracked: true }), UNCOMMITTED, 'dev');

    const [short, cut, oneLine] = [await readNew('short.ts'), await readNew('long.ts'), await readNew('minified.ts')];

    const lines = cut.split('\n').slice(1, -1);
    const keptBytes = lines.join('\n').length - lines.length + 1;
    assert.deepEqual(
      {
        short,
        isCutAtTheLimit: keptBytes <= 200 * 1024 && keptBytes > 200 * 1024 - 20,
        last: lines.at(-1),
        range: cut.split('\n')[0],
        oneLine: oneLine.split('\n')[1]?.length,
      },
      {
        short: '@@ -0,0 +1,2 @@\n+a\n+b\n\\ No newline at end of file\n',
        isCutAtTheLimit: true,
        last: `+line ${lines.length - 1}`,
        range: `@@ -0,0 +1,${lines.length} @@`,
        oneLine: 200 * 1024 + 1,
      },
    );
  });

  it('refuses a file outside the worktree, and a commit that is not a hash', async () => {
    const { worktreePath, changes } = await createBranch();
    const outside = generateChangedFile({ path: '../secret.ts', isUntracked: true });
    const target = path.join(worktreePath, 'written.txt');

    await assert.rejects(changes.fetchDiff(worktreePath, outside, UNCOMMITTED, 'dev'), /outside the worktree/);
    await assert.rejects(
      changes.fetchDiff(worktreePath, generateChangedFile(), { kind: 'commit', hash: `--output=${target}` }, 'dev'),
      /not the hash of a commit/,
    );

    assert.equal(fs.existsSync(target), false);
  });
});
