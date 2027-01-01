import fs from 'node:fs/promises';
import path from 'node:path';
import { type PromptFileSource, checkPromptPath, isPromptPath } from '#main/quick-prompts/domain/prompt-files.ts';
import { runCommand } from '#main/shared/infrastructure/run-command.ts';
import type { Repository } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { ENGLISH_MESSAGES_ENV, type RunGit } from './git-command.ts';
import { assertCommitHash, createReadingGit } from './git-reads.ts';

const FILE_BYTES = 256 * 1024;
const READ_TIMEOUT_MS = 10_000;
const FETCH_TIMEOUT_MS = 30_000;
const GREP = ['grep', '--no-color', '--no-recurse-submodules', '--no-textconv', '-l', '-z', '-I', '--fixed-strings'];
const REGULAR_BLOB = /^100(?:644|755) blob ([a-f0-9]{40,64})\t/;
// Git can exit successfully after skipping unreadable files or directories.
const REQUIRE_COMPLETE = { rejectStderr: /^(?:error|fatal|warning):/m };

// Old Git releases can ignore GIT_NO_LAZY_FETCH. Block all transports and turn off external readers as well.
const runPromptRead: RunGit = (cwd, args, options) =>
  runCommand('git', ['--no-pager', '--no-replace-objects', '-c', 'core.fsmonitor=false', ...args], {
    cwd,
    timeoutMs: READ_TIMEOUT_MS,
    ...options,
    env: { ...ENGLISH_MESSAGES_ENV, GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0' },
  });

const runPromptFetch: RunGit = (cwd, args, options) => runCommand('git', args, { cwd, ...options, env: { GIT_TERMINAL_PROMPT: '0' } });

export function createGitPromptFiles(git: RunGit = createReadingGit(runPromptRead), fetch: RunGit = runPromptFetch) {
  return { resolveBase, hasCommit, list, search, read, readTicketCopy, history };

  async function resolveBase({ path: directory, baseBranch }: Repository, isFetching: boolean): Promise<string> {
    await requireRepositoryRoot(directory);
    const local = `refs/heads/${baseBranch}`;
    const remote = `refs/remotes/origin/${baseBranch}`;
    await git(directory, ['check-ref-format', local]);
    if (isFetching) {
      // Ignore other destinations configured in remote.origin.fetch.
      const options = ['--refmap=', '--no-tags', '--no-write-fetch-head', '--no-recurse-submodules'];
      await fetch(directory, ['fetch', ...options, 'origin', `+${local}:${remote}`], { timeoutMs: FETCH_TIMEOUT_MS });
    }
    try {
      const commit = (await git(directory, ['rev-parse', '--verify', `${remote}^{commit}`])).trim();
      assertCommitHash(commit);
      return commit;
    } catch {
      throw new UserFacingError('errors.quickPrompts.baseNotFetched', { branch: baseBranch });
    }
  }

  async function hasCommit(directory: string, commit: string): Promise<boolean> {
    try {
      await requireRepositoryRoot(directory);
      await git(directory, ['cat-file', '-e', `${checkedCommit(commit)}^{commit}`]);
      return true;
    } catch {
      return false;
    }
  }

  async function requireRepositoryRoot(directory: string): Promise<void> {
    const prefix = await git(directory, ['rev-parse', '--show-prefix']).catch(() => null);
    if (prefix === null || prefix.trimEnd() !== '') throw new UserFacingError('errors.quickPrompts.repositoryRootRequired');
  }

  async function list(source: PromptFileSource, query: string, count: number): Promise<string[]> {
    const args =
      source.kind === 'commit'
        ? ['ls-tree', '-r', '-z', checkedCommit(source.commit)]
        : ['ls-files', '-z', '--deduplicate', '--cached', '--others', '--exclude-standard'];
    try {
      const output = await git(source.directory, args, REQUIRE_COMPLETE);
      const paths = source.kind === 'commit' ? regularBlobPaths(output) : output.split('\0');
      return await selectFiles(source, paths, count, query);
    } catch {
      throw new UserFacingError('errors.quickPrompts.listIncomplete');
    }
  }

  async function search(source: PromptFileSource, query: string, count: number): Promise<string[]> {
    // Git treats separate lines as alternative patterns, even with --fixed-strings.
    if (/[\r\n]/.test(query)) throw new UserFacingError('errors.quickPrompts.searchSingleLine');
    if (query === '') return [];
    try {
      const paths =
        source.kind === 'commit'
          ? await searchCommit(source.directory, checkedCommit(source.commit), query)
          : await searchWorktree(source, query);
      return await selectFiles(source, paths, count);
    } catch {
      throw new UserFacingError('errors.quickPrompts.searchIncomplete');
    }
  }

  async function searchCommit(directory: string, commit: string, query: string): Promise<string[]> {
    const paths = await grep(directory, [`--attr-source=${commit}`, ...GREP, '-e', query, commit, '--']);
    return paths.map((file) => file.slice(commit.length + 1));
  }

  async function searchWorktree(source: Extract<PromptFileSource, { kind: 'worktree' }>, query: string): Promise<string[]> {
    const paths = await grep(source.directory, [...GREP, '--untracked', '-e', query, '--']);
    // --untracked reads the actual files on disk, but skips even tracked paths that match an ignore rule.
    const ignored = await git(source.directory, ['ls-files', '-z', '--cached', '--ignored', '--exclude-standard'], REQUIRE_COMPLETE);
    if (!ignored) return paths;
    const tracked = await selectFiles(source, ignored.split('\0'), Infinity);
    for (const files of pathBatches(tracked)) {
      const extra = await grep(source.directory, [...GREP, '--untracked', '--no-exclude-standard', '-e', query, '--', ...files]);
      paths.push(...extra);
    }
    return paths.sort();
  }

  async function grep(directory: string, args: string[]): Promise<string[]> {
    try {
      const output = await git(directory, args, REQUIRE_COMPLETE);
      return output.split('\0').filter(Boolean);
    } catch (error) {
      // Only a silent status 1 means that no files match.
      if (error instanceof Error && error.message === 'git failed with the exit code 1, without a message.') return [];
      throw error;
    }
  }

  async function read(source: PromptFileSource, file: string): Promise<string> {
    checkPromptPath(file);
    const content = source.kind === 'commit' ? await readBlob(git, source, file) : await readWorktreeFile(source.directory, file);
    return requireText(content);
  }

  function history(source: PromptFileSource, file: string | null, count: number): Promise<string> {
    return git(
      source.directory,
      [
        'log',
        '--no-color',
        '-n',
        String(count),
        '--no-notes',
        '--no-show-signature',
        '--no-patch',
        '--format=%h %as %s',
        source.kind === 'commit' ? checkedCommit(source.commit) : 'HEAD',
        '--',
        ...(file ? [checkPromptPath(file)] : []),
      ],
      { maxOutputBytes: FILE_BYTES },
    );
  }
}

// Keep the literal paths below the command line limit, even on Windows.
function* pathBatches(paths: string[]): Generator<string[]> {
  let batch: string[] = [];
  let length = 0;
  for (const file of paths) {
    const size = Buffer.byteLength(file) + 3;
    if (length + size > 24_000 && batch.length) {
      yield batch;
      batch = [];
      length = 0;
    }
    batch.push(file);
    length += size;
  }
  if (batch.length) yield batch;
}

function* regularBlobPaths(tree: string): Generator<string> {
  for (const entry of tree.split('\0')) {
    const header = REGULAR_BLOB.exec(entry);
    if (header) yield entry.slice(header[0].length);
  }
}

async function selectFiles(source: PromptFileSource, paths: Iterable<string>, count: number, query = ''): Promise<string[]> {
  const needle = query.toLowerCase();
  const folders = new Map<string, boolean>();
  const selected = new Set<string>();
  for (const file of paths) {
    if (!file || !file.toLowerCase().includes(needle) || !isPromptPath(file)) continue;
    if (source.kind === 'worktree' && !(await isWorktreeFile(source.directory, file, folders))) continue;
    selected.add(file);
    if (selected.size >= count) break;
  }
  return [...selected];
}

// The index includes unstaged deletions and files outside a sparse checkout. Check each missing folder only once.
async function isWorktreeFile(root: string, file: string, folders: Map<string, boolean>): Promise<boolean> {
  const parts = file.split('/');
  const name = parts.pop()!;
  let directory = root;
  for (const part of parts) {
    directory = path.join(directory, part);
    if (!folders.has(directory)) folders.set(directory, (await inspectPath(directory))?.isDirectory() ?? false);
    if (!folders.get(directory)) return false;
  }
  return (await inspectPath(path.join(directory, name)))?.isFile() ?? false;
}

async function inspectPath(candidate: string) {
  try {
    return await fs.lstat(candidate);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function readTicketCopy(directory: string): Promise<string | null> {
  try {
    return requireText(await readWorktreeFile(directory, '.devaim/issue.md'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return null;
    throw error;
  }
}

function requireText(content: string): string {
  if (content.includes('\0') || content.includes('\ufffd')) throw new UserFacingError('errors.quickPrompts.fileNotText');
  return content;
}

async function readBlob(git: RunGit, { directory, commit }: Extract<PromptFileSource, { kind: 'commit' }>, file: string): Promise<string> {
  const tree = await git(directory, ['ls-tree', '--full-tree', '-z', checkedCommit(commit), '--', file]);
  if (!tree) throw new UserFacingError('errors.quickPrompts.fileMissing');
  const object = REGULAR_BLOB.exec(tree)?.[1];
  if (!object) throw new UserFacingError('errors.quickPrompts.fileNotText');
  let size: string;
  try {
    size = await git(directory, ['cat-file', '-s', object]);
  } catch {
    throw new UserFacingError('errors.quickPrompts.localObjectUnavailable');
  }
  if (Number(size) > FILE_BYTES) throw new UserFacingError('errors.quickPrompts.fileNotText');
  return git(directory, ['cat-file', 'blob', object], { maxOutputBytes: FILE_BYTES });
}

async function readWorktreeFile(directory: string, file: string): Promise<string> {
  const root = await fs.realpath(directory);
  const candidate = path.join(root, file);
  // Reject symbolic links even when their target is within the root. A citation always names the file it read.
  if ((await fs.realpath(candidate)) !== candidate) throw new UserFacingError('errors.quickPrompts.fileOutsideContext');
  if (!(await fs.lstat(candidate)).isFile()) throw new UserFacingError('errors.quickPrompts.fileNotText');
  const handle = await fs.open(candidate, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const stats = await handle.stat();
    if (!stats.isFile() || stats.size > FILE_BYTES) throw new UserFacingError('errors.quickPrompts.fileNotText');
    const bytes = Buffer.alloc(stats.size);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    return bytes.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

function checkedCommit(commit: string): string {
  assertCommitHash(commit);
  return commit;
}
