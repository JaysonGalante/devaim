import fs from 'node:fs';
import path from 'node:path';
import type { ChangesGateway } from '#main/git/application/project-changes.ts';
import { COMMIT_LIST_FORMAT, parseCommitList } from '#main/git/domain/commit-list.ts';
import { parseFileChanges } from '#main/git/domain/file-changes.ts';
import { buildNewFileDiff, parseGitStatus } from '#main/git/domain/git-status.ts';
import type { ChangedFile, CommittedChanges, DiffScope } from '#shared/contract';
import { UnreachableCaseError, UserFacingError } from '#shared/errors.ts';
import { type RunGit, runGitCommand } from './git-command.ts';

const MAX_NEW_FILE_PREVIEW_BYTES = 200 * 1024;
const MAX_COMMITS = 300;
// These reads write nothing in the index of git: its lock would make a commit of the agent fail. A path is no pattern, and
// a diff writes it as it is, accents included.
const GLOBAL_OPTIONS = ['--no-optional-locks', '--literal-pathspecs', '-c', 'diff.autoRefreshIndex=false', '-c', 'core.quotePath=false'];
const COMMIT_HASH = /^[0-9a-f]{40,64}$/;
// The settings of git on this computer, such as a tool that draws the diffs, do not change what devaim reads. The lines are
// those of the file.
const FILE_LIST_OPTIONS = ['--raw', '--numstat', '-z', '--find-renames'];
const DIFF_OPTIONS = ['--patch', '--unified=3', '--find-renames', '--submodule=short', '--no-ext-diff', '--no-textconv', '--no-color'];
const TREE_DIFF = ['diff-tree', '-r', '--root', '--no-commit-id'];

// Reads what changed in a worktree, again and again while the agent works there.
export function createGitChanges({ runGit = runGitCommand }: { runGit?: RunGit } = {}): ChangesGateway {
  const git: RunGit = (cwd, args) => runGit(cwd, [...GLOBAL_OPTIONS, ...args]);

  return {
    async fetchChanges(worktreePath, baseBranch) {
      const [uncommitted, committed] = await Promise.all([
        fetchUncommittedChanges(git, worktreePath),
        fetchCommittedChanges(git, worktreePath, baseBranch),
      ]);
      return { baseBranch, uncommitted, committed };
    },

    async fetchDiff(worktreePath, file, scope, baseBranch) {
      if (file.isUntracked) return readNewFileDiff(worktreePath, file.path);
      const revisions = await listRevisions(git, worktreePath, scope, baseBranch);
      return git(worktreePath, [...revisions, ...DIFF_OPTIONS, '--', ...listPaths(file)]);
    },
  };
}

async function fetchUncommittedChanges(git: RunGit, worktreePath: string): Promise<ChangedFile[]> {
  const [status, changes] = await Promise.all([
    git(worktreePath, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--find-renames']),
    // Only for the lines of each file. It fails on a branch that has no commit at all: its files still show.
    git(worktreePath, ['diff', ...FILE_LIST_OPTIONS, 'HEAD']).catch(() => ''),
  ]);
  const linesByPath = new Map(parseFileChanges(changes).map((file) => [file.path, file.lines]));
  return parseGitStatus(status).map((file) => {
    const lines = file.isUntracked ? undefined : linesByPath.get(file.path);
    return lines ? { ...file, lines } : file;
  });
}

async function fetchCommittedChanges(git: RunGit, worktreePath: string, baseBranch: string): Promise<CommittedChanges | null> {
  const start = await findBranchStart(git, worktreePath, baseBranch);
  if (start === null) return null;
  const [files, log] = await Promise.all([
    git(worktreePath, [...TREE_DIFF, ...FILE_LIST_OPTIONS, start, 'HEAD']),
    git(worktreePath, [
      'log',
      '--no-merges',
      '--no-show-signature',
      `--max-count=${MAX_COMMITS + 1}`,
      COMMIT_LIST_FORMAT,
      ...FILE_LIST_OPTIONS,
      `${start}..HEAD`,
    ]),
  ]);
  const newestFirst = parseCommitList(log);
  return {
    files: parseFileChanges(files),
    commits: newestFirst.slice(0, MAX_COMMITS).reverse(),
    hasOlderCommits: newestFirst.length > MAX_COMMITS,
  };
}

// The last commit that the branch shares with its base branch. The one of origin comes first, as devaim starts its
// branches there. Null when git knows neither, or when they share nothing.
async function findBranchStart(git: RunGit, worktreePath: string, baseBranch: string): Promise<string | null> {
  for (const base of [`refs/remotes/origin/${baseBranch}`, `refs/heads/${baseBranch}`]) {
    const start = await git(worktreePath, ['merge-base', base, 'HEAD']).catch(() => '');
    if (start) return start.trim();
  }
  return null;
}

// The command that compares what a diff shows, without its options.
async function listRevisions(git: RunGit, worktreePath: string, scope: DiffScope, baseBranch: string): Promise<string[]> {
  switch (scope.kind) {
    case 'uncommitted':
      return ['diff', 'HEAD'];
    case 'committed': {
      const start = await findBranchStart(git, worktreePath, baseBranch);
      if (start === null) throw new UserFacingError('errors.git.branchStartNotFound', { branch: baseBranch });
      return [...TREE_DIFF, start, 'HEAD'];
    }
    case 'commit':
      if (!COMMIT_HASH.test(scope.hash)) throw new Error(`${scope.hash} is not the hash of a commit.`);
      return [...TREE_DIFF, scope.hash];
    default:
      throw new UnreachableCaseError(scope);
  }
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
