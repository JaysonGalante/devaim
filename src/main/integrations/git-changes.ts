import fs from 'node:fs';
import path from 'node:path';
import type { ChangesGateway, ComparedCommits } from '#main/git/application/project-changes.ts';
import { COMMIT_LIST_FORMAT, parseCommitList } from '#main/git/domain/commit-list.ts';
import { parseFileChanges } from '#main/git/domain/file-changes.ts';
import { buildNewFileDiff } from '#main/git/domain/git-status.ts';
import type { ChangedFile, CommittedChanges, DiffOfFile, DiffScope } from '#shared/contract';
import { UnreachableCaseError, UserFacingError } from '#shared/errors.ts';
import type { RunGit } from './git-command.ts';
import {
  assertCommitHash,
  createReadingGit,
  fetchMissingCommit,
  findBranchStart,
  findStackStart,
  listUncommittedFiles,
} from './git-reads.ts';

const MAX_NEW_FILE_PREVIEW_BYTES = 200 * 1024;
const MAX_WHOLE_FILE_BYTES = 1024 * 1024;
const MAX_COMMITS = 300;
const DIFF_READ_TIMEOUT_MS = 10_000;
const LINES_AROUND_A_CHANGE = 3;
const EVERY_LINE = 1_000_000;
// The settings of git on this computer, such as a tool that draws the diffs, do not change what devaim reads. The lines are
// those of the file.
const FILE_LIST_OPTIONS = ['--raw', '--numstat', '-z', '--find-renames'];
const DIFF_OPTIONS = ['--patch', '--find-renames', '--submodule=short', '--no-ext-diff', '--no-textconv', '--no-color'];
const TREE_DIFF = ['diff-tree', '-r', '--root', '--no-commit-id'];

// Reads what changed in a worktree, again and again while the agent works there.
export function createGitChanges({ runGit }: { runGit?: RunGit } = {}): ChangesGateway {
  const git = createReadingGit(runGit);

  return {
    async fetchChanges(folder, compared) {
      const head = await findHead(git, folder, compared);
      const start = findStart(git, folder, compared);
      const [{ baseBranch }, uncommitted, committed] = await Promise.all([
        start,
        // What is not committed yet in the folder of the repository has nothing to do with a pull request read there.
        compared.headHash === undefined ? fetchUncommittedChanges(git, folder) : [],
        start.then(({ commit }) => (commit === null ? null : fetchCommittedChanges(git, folder, { start: commit, head }))),
      ]);
      return { baseBranch, uncommitted, committed };
    },

    async fetchDiff(folder, file, scope, compared) {
      if (file.isUntracked) {
        const diff = readNewFileDiff(folder, file.path);
        return { hunks: diff, wholeFile: diff };
      }
      if (scope.kind === 'uncommitted' && compared.headHash !== undefined) return { hunks: '', wholeFile: null };
      // The comparison base and both patch previews share one deadline.
      const deadline = performance.now() + DIFF_READ_TIMEOUT_MS;
      const gitForDiff: RunGit = (folder, args, options) => {
        const remaining = Math.max(1, Math.ceil(deadline - performance.now()));
        return git(folder, args, { ...options, timeoutMs: Math.min(options?.timeoutMs ?? remaining, remaining) });
      };
      return readFileDiff(gitForDiff, folder, await listRevisions(gitForDiff, folder, scope, compared), file);
    },
  };
}

// The last commit of the branch. That of a pull request can be on GitHub only.
async function findHead(git: RunGit, folder: string, { headHash }: ComparedCommits): Promise<string> {
  if (headHash === undefined) return 'HEAD';
  await fetchMissingCommit(git, folder, headHash);
  return headHash;
}

async function fetchUncommittedChanges(git: RunGit, worktreePath: string): Promise<ChangedFile[]> {
  const [status, changes] = await Promise.all([
    listUncommittedFiles(git, worktreePath),
    // Only for the lines of each file. It fails on a branch that has no commit at all: its files still show.
    git(worktreePath, ['diff', ...FILE_LIST_OPTIONS, 'HEAD']).catch(() => ''),
  ]);
  const linesByPath = new Map(parseFileChanges(changes).map((file) => [file.path, file.lines]));
  return status.map((file) => {
    const lines = file.isUntracked ? undefined : linesByPath.get(file.path);
    return lines ? { ...file, lines } : file;
  });
}

async function fetchCommittedChanges(
  git: RunGit,
  worktreePath: string,
  { start, head }: { start: string; head: string },
): Promise<CommittedChanges> {
  const [files, log] = await Promise.all([
    git(worktreePath, [...TREE_DIFF, ...FILE_LIST_OPTIONS, start, head]),
    git(worktreePath, [
      'log',
      '--no-merges',
      '--no-show-signature',
      `--max-count=${MAX_COMMITS + 1}`,
      COMMIT_LIST_FORMAT,
      ...FILE_LIST_OPTIONS,
      `${start}..${head}`,
    ]),
  ]);
  const newestFirst = parseCommitList(log);
  return {
    files: parseFileChanges(files),
    commits: newestFirst.slice(0, MAX_COMMITS).reverse(),
    hasOlderCommits: newestFirst.length > MAX_COMMITS,
  };
}

// Where the commits of the branch start, and the branch that it starts from. The one below it in its stack can be on GitHub only.
async function findStart(
  git: RunGit,
  folder: string,
  { baseBranch, stackedOn, headHash }: ComparedCommits,
): Promise<{ baseBranch: string; commit: string | null }> {
  // Only for a pull request that git had to get too: a branch of the project never waits for GitHub.
  if (headHash !== undefined && stackedOn?.headHash !== undefined) {
    await fetchMissingCommit(git, folder, stackedOn.headHash).catch(() => undefined);
  }
  const commit = stackedOn ? await findStackStart(git, folder, stackedOn, headHash) : null;
  if (stackedOn && commit !== null) return { baseBranch: stackedOn.name, commit };
  return { baseBranch, commit: await findBranchStart(git, folder, baseBranch, headHash) };
}

// The command that compares what a diff shows, without its options.
async function listRevisions(git: RunGit, worktreePath: string, scope: DiffScope, compared: ComparedCommits): Promise<string[]> {
  switch (scope.kind) {
    case 'uncommitted':
      return ['diff', 'HEAD'];
    case 'committed': {
      const requestedBase = compared.stackedOn?.name ?? compared.baseBranch;
      // The window names the base of its file list. Preserve the repository base's origin-first rule,
      // and don't let a missing stacked ref make its diff silently use the repository base instead.
      const stackedOn = requestedBase === compared.baseBranch ? undefined : compared.stackedOn;
      const { baseBranch, commit } = await findStart(git, worktreePath, { ...compared, stackedOn });
      if (commit === null || baseBranch !== requestedBase) {
        throw new UserFacingError('errors.git.branchStartNotFound', { branch: requestedBase });
      }
      return [...TREE_DIFF, commit, compared.headHash ?? 'HEAD'];
    }
    case 'commit':
      assertCommitHash(scope.hash);
      return [...TREE_DIFF, scope.hash];
    default:
      throw new UnreachableCaseError(scope);
  }
}

async function readFileDiff(git: RunGit, folder: string, revisions: string[], file: ChangedFile): Promise<DiffOfFile> {
  const read = (linesAround: number, options?: Parameters<RunGit>[2]) =>
    git(folder, [...revisions, ...DIFF_OPTIONS, `--unified=${linesAround}`, '--', ...listPaths(file)], options);
  const [hunks, wholeFile] = await Promise.all([
    read(LINES_AROUND_A_CHANGE),
    // Only for the colors: the diff shows without them. A fault of git makes the read above fail too.
    read(EVERY_LINE, { maxOutputBytes: MAX_WHOLE_FILE_BYTES }).catch(() => null),
  ]);
  return { hunks, wholeFile };
}

// Git shows a rename only when it is given both paths.
function listPaths({ path: filePath, previousPath }: ChangedFile): string[] {
  return previousPath ? [previousPath, filePath] : [filePath];
}

function readNewFileDiff(worktreePath: string, filePath: string): string {
  const absolutePath = path.resolve(worktreePath, filePath);
  if (!absolutePath.startsWith(`${worktreePath}${path.sep}`)) throw new Error(`${filePath} is outside the worktree.`);
  // As git does, a link shows where it leads, and not what is there.
  const isLink = fs.lstatSync(absolutePath).isSymbolicLink();
  const content = isLink ? Buffer.from(fs.readlinkSync(absolutePath)) : fs.readFileSync(absolutePath);
  const text = content.subarray(0, MAX_NEW_FILE_PREVIEW_BYTES).toString('utf8');
  // A long file is cut after a whole line.
  const isCut = content.length > MAX_NEW_FILE_PREVIEW_BYTES && text.includes('\n');
  return buildNewFileDiff(isCut ? text.slice(0, text.lastIndexOf('\n') + 1) : text);
}
