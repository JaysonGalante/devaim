import type { BranchHistoryGateway } from '#main/git/application/fetch-branches.ts';
import type { BranchMove, HistoryCommit } from '#main/git/domain/branch-below.ts';
import type { RunGit } from './git-command.ts';
import { createReadingGit, findBranchStart, listUncommittedFiles } from './git-reads.ts';

const MAX_COMMITS = 300;

// Reads what tells the branches of a project from each other: their commits, and where each one started.
export function createGitBranches({ runGit }: { runGit?: RunGit } = {}): BranchHistoryGateway {
  const git = createReadingGit(runGit);

  return {
    async fetchHistory(worktreePath, { branch, baseBranch }) {
      const [start, moves] = await Promise.all([findBranchStart(git, worktreePath, baseBranch), listMoves(git, worktreePath, branch)]);
      return { commits: start === null ? [] : await listCommits(git, worktreePath, start), moves };
    },

    async countUncommittedFiles(worktreePath) {
      return (await listUncommittedFiles(git, worktreePath)).length;
    },
  };
}

// The last commit of the branch comes first, whatever the dates.
async function listCommits(git: RunGit, worktreePath: string, start: string): Promise<HistoryCommit[]> {
  const options = ['--topo-order', '--no-show-signature', `--max-count=${MAX_COMMITS}`, '--format=%H %cI %P'];
  return splitLines(await git(worktreePath, ['log', ...options, `${start}..HEAD`])).map((line) => {
    const [hash = '', committedAt = '', ...parents] = line.split(' ');
    return { hash, committedAt, parents };
  });
}

// Every commit that the branch went to on this computer, the last one first. Git forgets them after a while.
async function listMoves(git: RunGit, worktreePath: string, branch: string): Promise<BranchMove[]> {
  const options = ['--no-show-signature', '--format=%H %gs'];
  const reflog = await git(worktreePath, ['reflog', 'show', ...options, `refs/heads/${branch}`]).catch(() => '');
  return splitLines(reflog).map((line) => {
    const space = line.indexOf(' ');
    return { hash: line.slice(0, space), reason: line.slice(space + 1) };
  });
}

function splitLines(output: string): string[] {
  return output.split('\n').filter((line) => line !== '');
}
