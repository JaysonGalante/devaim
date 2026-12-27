import { parseGitStatus } from '#main/git/domain/git-status.ts';
import { CommandTooSlowError } from '#main/shared/infrastructure/run-command.ts';
import type { ChangedFile } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { type RunGit, runGitCommand } from './git-command.ts';

// These reads write nothing in the index of git: its lock would make a commit of the agent fail. A path is no pattern, and
// a diff writes it as it is, accents included.
const GLOBAL_OPTIONS = ['--no-optional-locks', '--literal-pathspecs', '-c', 'diff.autoRefreshIndex=false', '-c', 'core.quotePath=false'];

const COMMIT_HASH = /^[0-9a-f]{40,64}$/;
const FETCH_TIMEOUT_MS = 30_000;

// Runs git for what devaim reads again and again while the agent works.
export function createReadingGit(runGit: RunGit = runGitCommand): RunGit {
  return (cwd, args, options) => runGit(cwd, [...GLOBAL_OPTIONS, ...args], options);
}

export async function listUncommittedFiles(git: RunGit, worktreePath: string): Promise<ChangedFile[]> {
  return parseGitStatus(await git(worktreePath, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--find-renames']));
}

// The last commit that a branch, or a commit, shares with a base branch. The one of origin comes first, as devaim starts its
// branches there. Null when git knows neither, or when they share nothing.
export async function findBranchStart(git: RunGit, folder: string, baseBranch: string, head = 'HEAD'): Promise<string | null> {
  for (const base of [`refs/remotes/origin/${baseBranch}`, `refs/heads/${baseBranch}`]) {
    const start = await findSharedCommit(git, folder, [head, base]);
    if (start !== null) return start;
  }
  return null;
}

// The last commit that a branch, or a commit, shares with the branch that it is stacked on. The agent can work on that one here and
// not push it, and a reviewer can change it on GitHub: the commit is the last one shared with any of them. Null when git knows none.
export async function findStackStart(
  git: RunGit,
  folder: string,
  { name, headHash }: { name: string; headHash?: string },
  head = 'HEAD',
): Promise<string | null> {
  const refs = [`refs/heads/${name}`, `refs/remotes/origin/${name}`];
  const listed = (await git(folder, ['for-each-ref', '--format=%(refname)', ...refs]).catch(() => '')).split('\n');
  const known = refs.filter((ref) => listed.includes(ref));
  if (headHash !== undefined && (await hasCommit(git, folder, headHash))) known.push(headHash);
  return known.length === 0 ? null : findSharedCommit(git, folder, [head, ...known]);
}

// Gets a commit that only GitHub has, such as the last one of a pull request. It changes no branch of the repository.
export async function fetchMissingCommit(git: RunGit, folder: string, hash: string): Promise<void> {
  assertCommitHash(hash);
  if (await hasCommit(git, folder, hash)) return;
  try {
    await git(folder, ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', 'origin', hash], { timeoutMs: FETCH_TIMEOUT_MS });
  } catch (error) {
    if (error instanceof CommandTooSlowError) throw new UserFacingError('errors.github.tooSlow', { seconds: FETCH_TIMEOUT_MS / 1000 });
    throw error;
  }
}

export function assertCommitHash(hash: string): void {
  if (!COMMIT_HASH.test(hash)) throw new Error(`${hash} is not the hash of a commit.`);
}

async function hasCommit(git: RunGit, folder: string, hash: string): Promise<boolean> {
  return git(folder, ['cat-file', '-e', `${hash}^{commit}`]).then(
    () => true,
    () => false,
  );
}

async function findSharedCommit(git: RunGit, folder: string, commits: string[]): Promise<string | null> {
  const shared = await git(folder, ['merge-base', ...commits]).catch(() => '');
  return shared.trim() || null;
}
