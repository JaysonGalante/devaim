import fs from 'node:fs';
import path from 'node:path';
import { buildNewFileDiff, parseGitStatus } from '#main/git/domain/git-status.ts';
import { type LockedWorktree, isNotGitRepositoryError, parseLockedWorktrees, parseWorktreeList } from '#main/git/domain/worktree-list.ts';
import type { WorktreeState } from '#main/projects/application/ports.ts';
import { DEVAIM_EXCLUDE_PATTERN } from '#main/projects/domain/devaim-files.ts';
import { isCommandSuccessful, runCommand } from '#main/shared/infrastructure/run-command.ts';
import type { ChangedFile } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

const MAX_NEW_FILE_PREVIEW_BYTES = 200 * 1024;
const MAX_GRAPH_COMMITS = 300;
const LOCKED_WORKTREE_ERROR = /cannot remove a locked working tree/i;
const PARTIAL_DELETE_ERROR = /failed to delete/i;
const GIT_ENGLISH_MESSAGES_ENV: NodeJS.ProcessEnv = { LC_ALL: '', LC_MESSAGES: 'C', LANGUAGE: 'C' };

export interface WorktreeRequest {
  repoPath: string;
  worktreePath: string;
  branch: string;
  baseBranch: string;
}

export interface GitCliOptions {
  runGit?: (cwd: string, args: string[]) => Promise<string>;
}

export function createGitCli({ runGit }: GitCliOptions = {}) {
  const git = runGit ?? ((cwd: string, args: string[]) => runCommand('git', args, { cwd, env: GIT_ENGLISH_MESSAGES_ENV }));

  const findListedWorktree = async (repoPath: string, worktreePath: string) => {
    const listed = parseWorktreeList(await git(repoPath, ['worktree', 'list', '--porcelain']));
    const realWorktreePath = resolveRealPath(worktreePath);
    return listed.find((entry) => resolveRealPath(entry.worktreePath) === realWorktreePath) ?? null;
  };

  const fetchWorktreeLock = async ({
    repoPath,
    worktreePath,
  }: {
    repoPath: string;
    worktreePath: string;
  }): Promise<LockedWorktree | null> => {
    const lockedWorktrees = parseLockedWorktrees(await git(repoPath, ['worktree', 'list', '--porcelain']));
    const realWorktreePath = resolveRealPath(worktreePath);
    return lockedWorktrees.find((lockedWorktree) => resolveRealPath(lockedWorktree.worktreePath) === realWorktreePath) ?? null;
  };

  return {
    async createWorktree({ repoPath, worktreePath, branch, baseBranch }: WorktreeRequest): Promise<void> {
      if (fs.existsSync(worktreePath)) {
        const currentBranch = (await git(worktreePath, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
        if (currentBranch !== branch) {
          throw new UserFacingError('errors.git.worktreeExists', {
            folder: worktreePath,
            branch: currentBranch,
          });
        }
        return;
      }
      await git(repoPath, ['check-ref-format', '--branch', branch]);
      await git(repoPath, ['fetch', 'origin', baseBranch]);
      const isExistingBranch = await isCommandSuccessful('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], {
        cwd: repoPath,
      });
      await git(
        repoPath,
        isExistingBranch
          ? ['worktree', 'add', worktreePath, branch]
          : ['worktree', 'add', '--no-track', '-b', branch, worktreePath, `origin/${baseBranch}`],
      );
    },

    async excludeDevaimDirectory(worktreePath: string): Promise<void> {
      const commonDir = (await git(worktreePath, ['rev-parse', '--path-format=absolute', '--git-common-dir'])).trim();
      const excludePath = path.join(commonDir, 'info', 'exclude');
      const content = fs.existsSync(excludePath) ? fs.readFileSync(excludePath, 'utf8') : '';
      if (content.split('\n').includes(DEVAIM_EXCLUDE_PATTERN)) return;
      fs.mkdirSync(path.dirname(excludePath), { recursive: true });
      fs.appendFileSync(excludePath, `${content === '' || content.endsWith('\n') ? '' : '\n'}${DEVAIM_EXCLUDE_PATTERN}\n`);
    },

    async fetchUncommittedFiles(worktreePath: string): Promise<string[]> {
      if (!fs.existsSync(worktreePath)) return [];
      try {
        return (await git(worktreePath, ['status', '--porcelain'])).split('\n').filter(Boolean);
      } catch (error) {
        if (isNotGitRepositoryError(error)) return [];
        throw error;
      }
    },

    async fetchWorktreeState({ repoPath, worktreePath }: { repoPath: string; worktreePath: string }): Promise<WorktreeState> {
      if (!fs.existsSync(worktreePath)) return { kind: 'missing' };
      const entry = await findListedWorktree(repoPath, worktreePath);
      if (!entry || entry.isPrunable) return { kind: 'not-a-worktree' };
      try {
        const uncommittedFiles = (await git(worktreePath, ['status', '--porcelain'])).split('\n').filter(Boolean);
        return { kind: 'worktree', uncommittedFiles };
      } catch (error) {
        if (isNotGitRepositoryError(error)) return { kind: 'not-a-worktree' };
        throw error;
      }
    },

    async deleteWorktree({
      repoPath,
      worktreePath,
      isForced,
    }: {
      repoPath: string;
      worktreePath: string;
      isForced: boolean;
    }): Promise<void> {
      if (!fs.existsSync(worktreePath)) {
        await git(repoPath, ['worktree', 'prune']);
        return;
      }
      if (resolveRealPath(worktreePath) === resolveRealPath(repoPath)) {
        throw new Error(`Refusing to remove the repository folder ${worktreePath}.`);
      }

      const listedEntry = await findListedWorktree(repoPath, worktreePath);
      if (listedEntry && listedEntry.lockReason !== null) {
        const reasonDetail = listedEntry.lockReason ? `, lock reason: ${listedEntry.lockReason}` : '';
        throw new Error(`fatal: cannot remove a locked working tree${reasonDetail}`);
      }
      const isRegisteredWorktree = listedEntry !== null && !listedEntry.isPrunable;
      if (!isRegisteredWorktree) {
        if (!isForced) throw new Error(`${worktreePath} is not a git worktree.`);
        try {
          await removeDirectoryReportingBlocker(worktreePath);
        } catch (error) {
          if (error instanceof DirectoryRemovalError) {
            throw new UserFacingError('errors.git.folderRemovalBlocked', {
              file: error.blockingPath,
              reason: error.reason,
            });
          }
          throw error;
        }
        await git(repoPath, ['worktree', 'prune']);
        return;
      }

      try {
        await git(repoPath, ['worktree', 'remove', ...(isForced ? ['--force'] : []), worktreePath]);
      } catch (gitError) {
        const gitMessage = gitError instanceof Error ? gitError.message : String(gitError);
        const isLocked =
          LOCKED_WORKTREE_ERROR.test(gitMessage) || (await fetchWorktreeLock({ repoPath, worktreePath }).catch(() => null)) !== null;
        if (isLocked) throw gitError;

        const stillRegistered = await findListedWorktree(repoPath, worktreePath)
          .then((entry) => entry !== null && !entry.isPrunable)
          .catch(() => true);
        if (!isForced && stillRegistered && !PARTIAL_DELETE_ERROR.test(gitMessage)) {
          throw gitError;
        }

        if (fs.existsSync(worktreePath)) {
          try {
            await removeDirectoryReportingBlocker(worktreePath);
          } catch (removalError) {
            await git(repoPath, ['worktree', 'prune']).catch(() => {});
            if (removalError instanceof DirectoryRemovalError) {
              throw new UserFacingError('errors.git.worktreeRemovalBlocked', {
                gitError: gitMessage,
                file: removalError.blockingPath,
                reason: removalError.reason,
              });
            }
            throw removalError;
          }
        }
      }
      await git(repoPath, ['worktree', 'prune']);
    },

    fetchWorktreeLock,

    async branchExists({ repoPath, branch }: { repoPath: string; branch: string }): Promise<boolean> {
      return isCommandSuccessful('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: repoPath });
    },

    async deleteBranch({ repoPath, branch }: { repoPath: string; branch: string }): Promise<void> {
      if (!(await isCommandSuccessful('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: repoPath }))) return;
      await git(repoPath, ['branch', '-D', branch]);
    },

    async fetchWorktreeBranch(worktreePath: string): Promise<string | null> {
      if (!fs.existsSync(worktreePath)) return null;
      try {
        return (await git(worktreePath, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim() || null;
      } catch {
        return null;
      }
    },

    async countUnpushedCommits({
      repoPath,
      worktreePath,
      branch,
    }: {
      repoPath: string;
      worktreePath?: string;
      branch: string;
    }): Promise<number> {
      let maxUnpushed = 0;
      if (worktreePath && fs.existsSync(worktreePath)) {
        try {
          const headCount = (await git(worktreePath, ['rev-list', '--count', 'HEAD', '--not', '--remotes'])).trim();
          maxUnpushed = Math.max(maxUnpushed, Number(headCount) || 0);
        } catch (error) {
          if (!isNotGitRepositoryError(error)) throw error;
        }
      }
      if (await isCommandSuccessful('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: repoPath })) {
        const branchCount = (await git(repoPath, ['rev-list', '--count', `refs/heads/${branch}`, '--not', '--remotes'])).trim();
        maxUnpushed = Math.max(maxUnpushed, Number(branchCount) || 0);
      }
      return maxUnpushed;
    },

    async inspectWorktree(worktreePath: string): Promise<{ branch: string; repoPath: string } | null> {
      if (!fs.existsSync(worktreePath)) return null;
      try {
        const branch = (await git(worktreePath, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
        if (!branch || branch === 'HEAD') return null;
        const commonDir = (await git(worktreePath, ['rev-parse', '--path-format=absolute', '--git-common-dir'])).trim();
        const repoPath = path.basename(commonDir) === '.git' ? path.dirname(commonDir) : commonDir;
        return { branch, repoPath };
      } catch {
        return null;
      }
    },

    async fetchChangedFiles(worktreePath: string): Promise<ChangedFile[]> {
      return parseGitStatus(await git(worktreePath, ['status', '--porcelain=v1', '-z', '--untracked-files=all']));
    },

    async fetchFileDiff(worktreePath: string, file: ChangedFile): Promise<string> {
      const absolutePath = path.resolve(worktreePath, file.path);
      if (!absolutePath.startsWith(`${worktreePath}${path.sep}`)) throw new Error(`${file.path} is outside the worktree.`);
      if (!file.isUntracked) return git(worktreePath, ['diff', 'HEAD', '--', file.path]);
      return buildNewFileDiff(fs.readFileSync(absolutePath).subarray(0, MAX_NEW_FILE_PREVIEW_BYTES).toString('utf8'));
    },

    async resolveExistingRefs(worktreePath: string, branches: string[]): Promise<string[]> {
      const refs: string[] = [];
      for (const branch of branches) {
        for (const ref of [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`]) {
          if (await isCommandSuccessful('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: worktreePath })) {
            refs.push(ref);
            break;
          }
        }
      }
      return refs;
    },

    async fetchCommitGraph(worktreePath: string, refs: string[], baseBranch: string): Promise<string> {
      if (refs.length === 0) return '';
      return git(worktreePath, [
        'log',
        '--graph',
        '--oneline',
        '--decorate=short',
        '--color=never',
        '--boundary',
        `-n${MAX_GRAPH_COMMITS}`,
        ...refs,
        `^origin/${baseBranch}`,
      ]);
    },

    async fetchDivergence(worktreePath: string, baseBranch: string): Promise<{ ahead: number; behind: number }> {
      const [behind = 0, ahead = 0] = (await git(worktreePath, ['rev-list', '--left-right', '--count', `origin/${baseBranch}...HEAD`]))
        .trim()
        .split(/\s+/)
        .map(Number);
      return { ahead, behind };
    },
  };
}

class DirectoryRemovalError extends Error {
  readonly blockingPath: string;
  readonly reason: string;

  constructor(blockingPath: string, cause: unknown) {
    const reason = formatFsErrorReason(cause);
    super(`Could not remove ${blockingPath} (${reason})`);
    this.blockingPath = blockingPath;
    this.reason = reason;
  }
}

async function removeDirectoryReportingBlocker(targetPath: string): Promise<void> {
  let stats: fs.Stats;
  try {
    stats = await fs.promises.lstat(targetPath);
  } catch (error) {
    if (isMissingFileError(error)) return;
    throw new DirectoryRemovalError(targetPath, error);
  }
  if (!stats.isDirectory()) {
    try {
      await fs.promises.unlink(targetPath);
    } catch (error) {
      if (isMissingFileError(error)) return;
      throw new DirectoryRemovalError(targetPath, error);
    }
    return;
  }
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(targetPath, { withFileTypes: true });
  } catch (error) {
    if (isMissingFileError(error)) return;
    throw new DirectoryRemovalError(targetPath, error);
  }
  let firstFailure: DirectoryRemovalError | null = null;
  for (const entry of entries) {
    const entryPath = path.join(targetPath, entry.name);
    try {
      if (entry.isDirectory()) {
        await removeDirectoryReportingBlocker(entryPath);
      } else {
        try {
          await fs.promises.unlink(entryPath);
        } catch (error) {
          if (!isMissingFileError(error)) throw new DirectoryRemovalError(entryPath, error);
        }
      }
    } catch (error) {
      if (!firstFailure) {
        firstFailure = error instanceof DirectoryRemovalError ? error : new DirectoryRemovalError(entryPath, error);
      }
    }
  }
  if (firstFailure) throw firstFailure;
  try {
    await fs.promises.rmdir(targetPath);
  } catch (error) {
    if (isMissingFileError(error)) return;
    if (isNotEmptyError(error)) {
      const remaining = await findFirstRemainingEntry(targetPath);
      if (remaining) {
        await removeDirectoryReportingBlocker(remaining);
        try {
          await fs.promises.rmdir(targetPath);
          return;
        } catch (retryError) {
          if (isMissingFileError(retryError)) return;
          throw new DirectoryRemovalError((await findFirstRemainingEntry(targetPath)) ?? targetPath, retryError);
        }
      }
    }
    throw new DirectoryRemovalError(targetPath, error);
  }
}

async function findFirstRemainingEntry(directoryPath: string): Promise<string | null> {
  try {
    const [first] = await fs.promises.readdir(directoryPath);
    return first ? path.join(directoryPath, first) : null;
  } catch {
    return null;
  }
}

function isMissingFileError(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

function isNotEmptyError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === 'ENOTEMPTY' || code === 'EBUSY';
}

function formatFsErrorReason(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/,\s*[a-z]+\s+'.*'$/i, '');
}

function resolveRealPath(filePath: string): string {
  return fs.existsSync(filePath) ? fs.realpathSync(filePath) : path.resolve(filePath);
}
