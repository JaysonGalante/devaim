import fs from 'node:fs';
import path from 'node:path';
import { buildNewFileDiff, parseGitStatus } from '#main/git/domain/git-status.ts';
import { type LockedWorktree, parseLockedWorktrees } from '#main/git/domain/worktree-list.ts';
import { DEVAIM_EXCLUDE_PATTERN } from '#main/projects/domain/devaim-files.ts';
import { isCommandSuccessful, runCommand } from '#main/shared/infrastructure/run-command.ts';
import type { ChangedFile } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

const MAX_NEW_FILE_PREVIEW_BYTES = 200 * 1024;
const MAX_GRAPH_COMMITS = 300;

export interface WorktreeRequest {
  repoPath: string;
  worktreePath: string;
  branch: string;
  baseBranch: string;
}

export function createGitCli() {
  const git = (cwd: string, args: string[]) => runCommand('git', args, { cwd });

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
      return (await git(worktreePath, ['status', '--porcelain'])).split('\n').filter(Boolean);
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
      if (fs.existsSync(worktreePath)) await git(repoPath, ['worktree', 'remove', ...(isForced ? ['--force'] : []), worktreePath]);
      await git(repoPath, ['worktree', 'prune']);
    },

    async fetchWorktreeLock({ repoPath, worktreePath }: { repoPath: string; worktreePath: string }): Promise<LockedWorktree | null> {
      const lockedWorktrees = parseLockedWorktrees(await git(repoPath, ['worktree', 'list', '--porcelain']));
      const realWorktreePath = resolveRealPath(worktreePath);
      return lockedWorktrees.find((lockedWorktree) => resolveRealPath(lockedWorktree.worktreePath) === realWorktreePath) ?? null;
    },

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
        const headCount = (await git(worktreePath, ['rev-list', '--count', 'HEAD', '--not', '--remotes'])).trim();
        maxUnpushed = Math.max(maxUnpushed, Number(headCount) || 0);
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

function resolveRealPath(filePath: string): string {
  return fs.existsSync(filePath) ? fs.realpathSync(filePath) : filePath;
}
