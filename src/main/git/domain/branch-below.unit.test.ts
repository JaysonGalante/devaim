import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type BranchHistory, type BranchMove, findBranchBelow } from './branch-below.ts';

// The moves of a branch, in the words of git. "0" is a commit of the base branch.
const createdFrom = (from: string, hash = '0'): BranchMove => ({ hash, reason: `branch: Created from ${from}` });
const committed = (hashes: string): BranchMove[] => [...hashes].map((hash) => ({ hash, reason: `commit: feat: ${hash}` }));
const reset = (hash: string, to = 'HEAD~1'): BranchMove => ({ hash, reason: `reset: moving to ${to}` });
const rebased = (hash: string, onto: string): BranchMove => ({ hash, reason: `rebase (finish): refs/heads/screen onto ${onto}` });
const merged = (hash: string, from: string): BranchMove => ({ hash, reason: `merge ${from}: Merge made by the 'ort' strategy.` });
const pulled = (hash: string, onto: string): BranchMove => ({
  hash,
  reason: `pull --rebase origin dev (finish): refs/heads/screen onto ${onto}`,
});
const forwarded = (hash: string, from: string): BranchMove => ({ hash, reason: `merge ${from}: Fast-forward` });
const renamed = (hash: string, from: string, to: string): BranchMove => ({
  hash,
  reason: `Branch: renamed refs/heads/${from} to refs/heads/${to}`,
});

// A branch with these commits and these moves, the first one first. By default, it started on the base branch, and made its commits.
function generateHistory(
  name: string,
  commits: string,
  moves: BranchMove[] = [createdFrom('origin/dev'), ...committed(commits)],
  repositoryId = 'shop',
): BranchHistory {
  const listed = [...commits].map((hash, index) => ({
    hash,
    parents: [commits[index - 1] ?? '0'],
    committedAt: '2026-01-05T10:00:00Z',
  }));
  return {
    worktreePath: `/worktrees/${name}`,
    name,
    repositoryId,
    baseBranch: 'dev',
    commits: listed.reverse(),
    moves: moves.toReversed(),
  };
}

const describeBelow = (branches: BranchHistory[]) =>
  branches.map((branch) => `${branch.name} on ${findBranchBelow(branch, branches)?.name ?? 'dev'}`);

describe('the branch below another one', () => {
  itParam(
    'is ${value.expected} for ${value.what}',
    [
      {
        what: 'branches started one from the other',
        branches: [
          generateHistory('a', '12'),
          generateHistory('b', '123', [createdFrom('a', '2'), ...committed('3')]),
          generateHistory('c', '1234', [createdFrom('b', '3'), ...committed('4')]),
        ],
        expected: ['a on dev', 'b on a', 'c on b'],
      },
      {
        what: 'a branch in the middle that wrote its commit again',
        branches: [
          generateHistory('a', '1'),
          generateHistory('b', '19', [createdFrom('HEAD', '1'), ...committed('29')]),
          generateHistory('c', '123', [createdFrom('HEAD', '2'), ...committed('3')]),
        ],
        expected: ['a on dev', 'b on a', 'c on b'],
      },
      {
        what: 'a branch that wrote its commits again, squashed into one',
        branches: [
          generateHistory('a', '1'),
          generateHistory('b', '19', [createdFrom('a', '1'), ...committed('23'), reset('1', 'HEAD~2'), ...committed('9')]),
        ],
        expected: ['a on dev', 'b on a'],
      },
      {
        what: 'branches started from a commit, while another one that started there has none of its own',
        branches: [
          generateHistory('c', '1', [createdFrom('HEAD', '1')]),
          generateHistory('d', '13', [createdFrom('HEAD', '1'), ...committed('3')]),
          generateHistory('a', '12'),
        ],
        expected: ['c on a', 'd on a', 'a on dev'],
      },
      {
        what: 'branches started from a commit, one of which was renamed and undid its own',
        branches: [
          generateHistory('c', '1', [createdFrom('HEAD', '1'), renamed('1', 'old', 'c'), ...committed('4'), reset('1')]),
          generateHistory('d', '13', [createdFrom('HEAD', '1'), ...committed('3')]),
          generateHistory('a', '9', [createdFrom('dev'), ...committed('19')]),
        ],
        expected: ['c on a', 'd on a', 'a on dev'],
      },
      {
        what: 'a branch started by name from one without a commit yet, which writes its own again',
        branches: [
          generateHistory('a', '1'),
          generateHistory('b', '9', [createdFrom('a'), ...committed('23'), reset('0'), ...committed('9')]),
        ],
        expected: ['a on dev', 'b on a'],
      },
      {
        what: 'a branch started by name from one without a commit of its own yet, on top of another one',
        branches: [
          generateHistory('a', '12'),
          generateHistory('b', '123', [createdFrom('a', '2'), ...committed('3')]),
          generateHistory('c', '124', [createdFrom('b', '2'), ...committed('4')]),
        ],
        expected: ['a on dev', 'b on a', 'c on b'],
      },
      {
        what: 'a branch started from another one as pushed, which was renamed since',
        branches: [
          generateHistory('c', '1', [createdFrom('HEAD', '1')]),
          generateHistory('api', '14', [createdFrom('HEAD', '1'), renamed('1', 'a', 'api'), ...committed('4')]),
          generateHistory('b', '13', [createdFrom('origin/a', '1'), ...committed('3')]),
        ],
        expected: ['c on dev', 'api on dev', 'b on api'],
      },
      {
        what: 'a branch started from another one as pushed, with a commit of a reviewer that this one does not have yet',
        branches: [generateHistory('a', '14'), generateHistory('b', '123', [createdFrom('origin/a', '2'), ...committed('3')])],
        expected: ['a on dev', 'b on a'],
      },
      {
        what: 'a branch started from one that no longer has this name',
        branches: [generateHistory('a', '9'), generateHistory('b', '12', [createdFrom('a', '1'), ...committed('2')])],
        expected: ['a on dev', 'b on dev'],
      },
      {
        what: 'a branch started from a commit that a fast-forward gave to another one',
        branches: [
          generateHistory('a', '12', [createdFrom('dev'), forwarded('1', 'side'), ...committed('2')]),
          generateHistory('b', '13', [createdFrom('HEAD', '1'), ...committed('3')]),
        ],
        expected: ['a on dev', 'b on a'],
      },
      {
        what: 'a branch started from a commit that one made, and that another one took with a fast-forward',
        branches: [
          generateHistory('b', '13', [createdFrom('dev'), forwarded('1', 'a'), ...committed('3')]),
          generateHistory('a', '12'),
          generateHistory('c', '14', [createdFrom('HEAD', '1'), ...committed('4')]),
        ],
        expected: ['b on dev', 'a on dev', 'c on a'],
      },
      {
        what: 'a branch that a rebase put on another one, which went on',
        branches: [generateHistory('a', '12'), generateHistory('b', '13', [createdFrom('dev'), ...committed('4'), rebased('3', '1')])],
        expected: ['a on dev', 'b on a'],
      },
      {
        what: 'a branch that a rebase put higher in the stack, on a branch which went on',
        branches: [
          generateHistory('a', '1'),
          generateHistory('b', '124', [createdFrom('a', '1'), ...committed('24')]),
          generateHistory('c', '123', [createdFrom('a', '1'), ...committed('9'), rebased('3', '2')]),
        ],
        expected: ['a on dev', 'b on a', 'c on b'],
      },
      {
        what: 'a branch that a rebase put back on the base branch',
        branches: [generateHistory('a', '1'), generateHistory('b', '9', [createdFrom('a', '1'), ...committed('2'), rebased('9', '0')])],
        expected: ['a on dev', 'b on dev'],
      },
      {
        what: 'a branch that a pull put back on the base branch',
        branches: [generateHistory('a', '1'), generateHistory('b', '9', [createdFrom('a', '1'), ...committed('2'), pulled('9', '0')])],
        expected: ['a on dev', 'b on dev'],
      },
      {
        what: 'a branch that went back to where it started, by name, from one without a commit of its own then',
        branches: [
          generateHistory('a', '1'),
          generateHistory('b', '12', [createdFrom('HEAD', '1'), ...committed('2')]),
          generateHistory('c', '1', [createdFrom('b', '1'), ...committed('5'), reset('1')]),
        ],
        expected: ['a on dev', 'b on a', 'c on b'],
      },
      {
        what: 'a branch that a rebase put on a commit of its own, which another one took',
        branches: [
          generateHistory('a', '25', [createdFrom('dev'), forwarded('2', 'b'), ...committed('5')]),
          generateHistory('b', '29', [createdFrom('dev'), ...committed('234'), rebased('9', '2')]),
        ],
        expected: ['a on dev', 'b on dev'],
      },
      {
        what: 'a branch started again from the base branch',
        branches: [
          generateHistory('a', '1'),
          generateHistory('b', '9', [createdFrom('a', '1'), ...committed('2'), reset('0', 'origin/dev'), ...committed('9')]),
        ],
        expected: ['a on dev', 'b on dev'],
      },
      {
        what: 'a branch created again on another one, which wrote its commit again',
        branches: [
          generateHistory('a', '4', [createdFrom('dev'), ...committed('14')]),
          generateHistory('b', '13', [
            createdFrom('dev'),
            ...committed('2'),
            { hash: '1', reason: 'branch: Reset to a' },
            ...committed('3'),
          ]),
        ],
        expected: ['a on dev', 'b on a'],
      },
      {
        what: 'a branch created again on the base branch',
        branches: [
          generateHistory('a', '1'),
          generateHistory('b', '9', [createdFrom('a', '1'), { hash: '0', reason: 'branch: Reset to origin/dev' }, ...committed('9')]),
        ],
        expected: ['a on dev', 'b on dev'],
      },
      {
        what: 'a branch that took another one with a merge, listed before it',
        branches: [generateHistory('b', '12m3', [createdFrom('dev'), merged('m', 'a'), ...committed('3')]), generateHistory('a', '12')],
        expected: ['b on a', 'a on dev'],
      },
      {
        what: 'a branch that took one started from the same commit',
        branches: [
          generateHistory('a', '1'),
          generateHistory('b', '12', [createdFrom('a', '1'), ...committed('2')]),
          generateHistory('c', '132m', [createdFrom('a', '1'), ...committed('3'), merged('m', 'b')]),
        ],
        expected: ['a on dev', 'b on a', 'c on b'],
      },
      {
        what: 'a branch that took one started elsewhere, while its own went on',
        branches: [
          generateHistory('a', '14'),
          generateHistory('b', '2'),
          generateHistory('c', '132m', [createdFrom('a', '1'), ...committed('3'), merged('m', 'b')]),
        ],
        expected: ['a on dev', 'b on dev', 'c on a'],
      },
      {
        what: 'a branch that brings several together',
        branches: [
          generateHistory('a', '1'),
          generateHistory('b', '2'),
          generateHistory('c', '1m2n', [createdFrom('dev'), merged('m', 'a'), merged('n', 'b')]),
        ],
        expected: ['a on dev', 'b on dev', 'c on dev'],
      },
      {
        what: 'a branch that took those stacked on it',
        branches: [
          generateHistory('a', '1234', [createdFrom('dev'), ...committed('1'), forwarded('3', 'c'), ...committed('4')]),
          generateHistory('b', '12', [createdFrom('a', '1'), ...committed('2')]),
          generateHistory('c', '123', [createdFrom('b', '2'), ...committed('3')]),
        ],
        expected: ['a on dev', 'b on a', 'c on b'],
      },
      {
        what: 'a branch that took one, while another one started from it has no commit of its own',
        branches: [
          generateHistory('c', '1', [createdFrom('HEAD', '1')]),
          generateHistory('b', '1m2', [createdFrom('dev'), merged('m', 'a'), ...committed('2')]),
          generateHistory('a', '13'),
        ],
        expected: ['c on a', 'b on dev', 'a on dev'],
      },
      {
        what: 'branches taken from GitHub, one with all the commits of the other',
        branches: [
          generateHistory('b', '123', [createdFrom('refs/remotes/origin/b', '3')]),
          generateHistory('a', '12', [createdFrom('refs/remotes/origin/a', '2')]),
        ],
        expected: ['b on a', 'a on dev'],
      },
      {
        what: 'branches that git keeps nothing of, one with all the commits of the other',
        branches: [generateHistory('b', '123', []), generateHistory('a', '12', [])],
        expected: ['b on a', 'a on dev'],
      },
      {
        what: 'branches with the same commits, taken from GitHub',
        branches: [
          generateHistory('a', '12', [createdFrom('refs/remotes/origin/a', '2')]),
          generateHistory('b', '12', [createdFrom('refs/remotes/origin/b', '2')]),
        ],
        expected: ['a on dev', 'b on dev'],
      },
      {
        what: 'branches started from the same commit of the base branch',
        branches: [generateHistory('a', '1'), generateHistory('b', '2'), generateHistory('c', '')],
        expected: ['a on dev', 'b on dev', 'c on dev'],
      },
      {
        what: 'a branch started from a commit of the base branch that another one went to, by any way',
        branches: [
          generateHistory('a', '1', [createdFrom('origin/dev', 'old'), forwarded('0', 'origin/dev'), ...committed('1')]),
          generateHistory('b', '2', [createdFrom('origin/dev', 'old'), rebased('0', '0'), ...committed('2')]),
          generateHistory('c', '3'),
        ],
        expected: ['a on dev', 'b on dev', 'c on dev'],
      },
      {
        what: 'a branch started from the base branch of this computer, which has another one not pushed yet',
        branches: [generateHistory('a', '12'), generateHistory('b', '13', [createdFrom('dev', '1'), ...committed('3')])],
        expected: ['a on dev', 'b on dev'],
      },
      {
        what: 'a branch that a rebase put on a commit of its own, or on one that a reviewer pushed',
        branches: [
          generateHistory('a', '1'),
          generateHistory('b', '129', [createdFrom('HEAD', '1'), ...committed('234'), rebased('9', '2')]),
          generateHistory('c', '1589', [createdFrom('HEAD', '1'), ...committed('57'), rebased('9', '8')]),
          generateHistory('d', '1589', [createdFrom('refs/remotes/origin/d', '8'), rebased('9', '8')]),
        ],
        expected: ['a on dev', 'b on a', 'c on a', 'd on a'],
      },
      {
        what: 'a branch started again from another one, which went on',
        branches: [generateHistory('a', '12'), generateHistory('b', '13', [createdFrom('dev'), reset('1', 'a'), ...committed('3')])],
        expected: ['a on dev', 'b on a'],
      },
      {
        what: 'a branch taken from GitHub, which was renamed since',
        branches: [
          generateHistory('b', '12', [createdFrom('refs/remotes/origin/old', '2'), renamed('2', 'old', 'b')]),
          generateHistory('a', '1'),
        ],
        expected: ['b on a', 'a on dev'],
      },
      {
        what: 'a branch that went to the last commit of one started from it, at any height',
        branches: [
          generateHistory('a', '123', [createdFrom('dev'), ...committed('1'), reset('3', 'c')]),
          generateHistory('b', '12', [createdFrom('a', '1'), ...committed('2')]),
          generateHistory('c', '123', [createdFrom('b', '2'), ...committed('3')]),
        ],
        expected: ['a on dev', 'b on a', 'c on b'],
      },
      {
        what: 'a branch without a commit of its own, brought up to date with the one that it started from',
        branches: [
          generateHistory('a', '14'),
          generateHistory('b', '124m', [createdFrom('a', '1'), ...committed('2'), merged('m', 'a')]),
          generateHistory('c', '124m', [createdFrom('b', '1'), forwarded('m', 'b')]),
        ],
        expected: ['a on dev', 'b on a', 'c on b'],
      },
      {
        what: 'a branch started from a merge commit that another one made, and that a third one took',
        branches: [
          generateHistory('c', '1m4', [createdFrom('dev'), forwarded('m', 'a'), ...committed('4')]),
          generateHistory('a', '1m2', [createdFrom('dev'), ...committed('1'), merged('m', 'side'), ...committed('2')]),
          generateHistory('b', '1m3', [createdFrom('HEAD', 'm'), ...committed('3')]),
        ],
        expected: ['c on dev', 'a on dev', 'b on a'],
      },
      {
        what: 'two branches that each say that they were created from the other, and a third one on top',
        branches: [
          generateHistory('c', '124', [createdFrom('a', '2'), ...committed('4')]),
          generateHistory('a', '12', [createdFrom('b', '1'), ...committed('2')]),
          generateHistory('b', '13', [createdFrom('a', '1'), ...committed('3')]),
        ],
        expected: ['c on a', 'a on dev', 'b on dev'],
      },
      {
        what: 'a branch with the same commits in another repository',
        branches: [generateHistory('a', '12'), generateHistory('b', '123', [createdFrom('a', '2'), ...committed('3')], 'api')],
        expected: ['a on dev', 'b on dev'],
      },
    ],
    ({ branches, expected }) => {
      const below = describeBelow(branches);

      assert.deepEqual(below, expected);
    },
  );
});
