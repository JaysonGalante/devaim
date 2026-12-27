import { describe, expect, it } from 'vitest';
import type { BranchPullRequest, ProjectBranch, TrackedBranch } from '#shared/contract';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { generateProjectBranch } from '#test-support/generators/branch-changes.ts';
import { generateBranchEntry } from '#test-support/generators/branch-entry.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { generateReviewComment } from '#test-support/generators/review-comment.ts';
import { describeStackPlace, findTopOfStack, listBranchesAbove } from './branch-stack.ts';
import {
  countBranchesToSee,
  describeEntryFacts,
  describeEntryState,
  findBranchTab,
  listBranchGroups,
  searchEntries,
} from './branch-list.ts';
import {
  type BranchEntry,
  describeRequestedBranch,
  findChangesPlace,
  findEntry,
  listBranchEntries,
  moveToWorktrees,
} from './project-branches.ts';

const render = createTextRenderer('en');
// Each letter is a commit, the first one first.
const commits = (hashes: string) => Array.from(hashes, (hash) => ({ hash, committedAt: '2026-01-05T10:00:00Z' })).reverse();

// A project whose branches are named after their worktree: a in /w/a, and so on, the first one its own.
function generateFacts(
  branches: Array<Partial<ProjectBranch> & { name: string }>,
  pullRequests: Array<Partial<BranchPullRequest>> | undefined = [],
) {
  const read = branches.map(({ name, ...branch }) => generateProjectBranch({ name, worktreePath: `/w/${name}`, ...branch }));
  const [own, ...others] = read.map(
    ({ name, worktreePath, repositoryId }): TrackedBranch => ({ branch: name, worktreePath, repositoryId, isAgentActive: false }),
  );
  const project = generateProject({
    branch: own?.branch,
    worktreePath: own?.worktreePath,
    repositoryId: own?.repositoryId,
    branches: others,
  });
  const generated = pullRequests.map((pullRequest) => generateBranchPullRequest(pullRequest));
  return { project, branches: read, pullRequests: [{ repositoryId: 'default', pullRequests: generated }] };
}

const list = (...parameters: Parameters<typeof generateFacts>) => listBranchEntries(generateFacts(...parameters));

function find(entries: readonly BranchEntry[], name: string): BranchEntry {
  const entry = entries.find((candidate) => candidate.name === name);
  if (!entry) throw new Error(`No entry for ${name}`);
  return entry;
}

const describeEntries = (entries: readonly BranchEntry[]) =>
  entries.map(({ name, pullRequest, below, base }) => {
    const belowName = entries.find(({ id }) => id === below)?.name;
    return `${name}${pullRequest ? ` #${String(pullRequest.number)}` : ''} on ${belowName ?? `the base ${String(base)}`}`;
  });

// a (#1) under b (#2) under c (#3), then help, without a pull request, on c. side is on its own.
const STACK: Parameters<typeof generateFacts> = [
  [
    { name: 'a', commits: commits('1') },
    { name: 'side', commits: commits('9') },
    { name: 'help', commits: commits('12345'), stackedOn: '/w/c' },
    { name: 'c', commits: commits('123'), stackedOn: '/w/b' },
    { name: 'b', commits: commits('12'), stackedOn: '/w/a' },
  ],
  [
    { number: 1, headRefName: 'a', baseRefName: 'dev' },
    { number: 2, headRefName: 'b', baseRefName: 'a' },
    { number: 3, headRefName: 'c', baseRefName: 'b' },
  ],
];

describe('the branches of a project', () => {
  it('come with their pull requests, each followed by those stacked on it', () => {
    expect(describeEntries(list(...STACK))).toEqual([
      'a #1 on the base dev',
      'b #2 on a',
      'c #3 on b',
      'help on c',
      'side on the base dev',
    ]);
  });

  it('keep their order whatever the state of their pull requests', () => {
    const [branches, pullRequests] = STACK;

    const entries = list(
      branches,
      pullRequests?.map((pullRequest) => ({ ...pullRequest, isDraft: true, checks: 'failed' })),
    );

    expect(entries.map(({ name }) => name)).toEqual(['a', 'b', 'c', 'help', 'side']);
  });

  it('show before git and GitHub are read, under the name that devaim knows', () => {
    const { project } = generateFacts(...STACK);

    const entries = listBranchEntries({ project, branches: undefined, pullRequests: undefined });

    expect(entries.map(({ name, key, pullRequest, base }) => ({ name, key, pullRequest, base }))).toEqual(
      ['a', 'side', 'help', 'c', 'b'].map((name) => ({ name, key: `/w/${name}`, pullRequest: null, base: undefined })),
    );
  });

  it('take the name that the agent gave them, and the pull request of that name in their repository', () => {
    const { project, branches } = generateFacts([{ name: 'a' }]);
    const renamed = branches.map((branch) => ({ ...branch, name: 'feat/a' }));
    const [mine, other] = [generateBranchPullRequest({ headRefName: 'feat/a' }), generateBranchPullRequest({ headRefName: 'feat/a' })];

    const [entry] = listBranchEntries({
      project,
      branches: renamed,
      pullRequests: [
        { repositoryId: 'api', pullRequests: [other] },
        { repositoryId: 'default', pullRequests: [mine] },
      ],
    });

    expect({ name: entry?.name, pullRequest: entry?.pullRequest }).toEqual({ name: 'feat/a', pullRequest: mine });
  });

  it('are told apart by their folder when they have the same name', () => {
    const entries = list([
      { name: 'dev-1', worktreePath: '/worktrees/shop' },
      { name: 'dev-1', worktreePath: '/worktrees/web/' },
      { name: 'dev-1', worktreePath: 'C:\\worktrees\\api\\' },
      { name: 'dev-2', worktreePath: '/worktrees/other' },
    ]);

    expect(entries.map(({ label }) => label)).toEqual(['dev-1 (shop)', 'dev-1 (web)', 'dev-1 (api)', 'dev-2']);
  });

  it('are listed once when the project tracks its own worktree', () => {
    const { project, branches, pullRequests } = generateFacts([{ name: 'a' }]);
    const own = { branch: 'a', worktreePath: '/w/a', repositoryId: 'default', isAgentActive: true };

    expect(listBranchEntries({ project: { ...project, branches: [own] }, branches, pullRequests })).toHaveLength(1);
  });

  it('have an id without a space, whatever their folder', () => {
    const [entry] = list([{ name: 'a', worktreePath: '/my worktrees/a' }]);

    expect({ key: entry?.key, hasSpace: entry?.id.includes(' ') }).toEqual({ key: '/my worktrees/a', hasSpace: false });
  });

  it.each<{ what: string; active: string[]; expected: string[] }>([
    { what: 'its own branch', active: [], expected: ['a'] },
    { what: 'another one', active: ['b'], expected: ['b'] },
  ])('tell where the agent works: on $what', ({ active, expected }) => {
    const { project, branches, pullRequests } = generateFacts([{ name: 'a' }, { name: 'b' }]);
    const tracked = project.branches?.map((branch) => ({ ...branch, isAgentActive: active.includes(branch.branch) }));

    const entries = listBranchEntries({ project: { ...project, branches: tracked }, branches, pullRequests });

    expect(entries.filter(({ isAgentHere }) => isAgentHere).map(({ name }) => name)).toEqual(expected);
  });

  it('do not tell where the agent works when there is only one', () => {
    expect(list([{ name: 'a' }])[0]?.isAgentHere).toBe(false);
  });

  it('count their own commits only', () => {
    expect(list(...STACK).map(({ name, commitCount }) => `${name} ${String(commitCount)}`)).toEqual([
      'a 1',
      'b 1',
      'c 1',
      'help 2',
      'side 1',
    ]);
  });

  it('name their repository when the project has several', () => {
    const entries = list([{ name: 'a' }, { name: 'b', repositoryId: 'api', repositoryName: 'the-api' }]);

    expect({ several: entries.map(({ repositoryName }) => repositoryName), one: list(...STACK)[0]?.repositoryName }).toEqual({
      several: ['shop', 'the-api'],
      one: null,
    });
  });
});

describe('a branch in its stack', () => {
  it('is on the base of its pull request, over what git tells', () => {
    const entries = list(
      [{ name: 'a' }, { name: 'b', stackedOn: '/w/a' }],
      [
        { headRefName: 'a', baseRefName: 'dev' },
        { headRefName: 'b', baseRefName: 'release' },
      ],
    );

    expect({ below: find(entries, 'b').below, base: find(entries, 'b').base }).toEqual({ below: null, base: 'release' });
  });

  it('is no longer on a branch whose pull request is over, but on the one under it', () => {
    const over = { state: 'merged', closedAt: '2026-01-06T10:00:00Z' } as const;
    const branches = [
      { name: 'a', commits: commits('1') },
      { name: 'b', commits: commits('12'), stackedOn: '/w/a' },
      { name: 'c', commits: commits('123'), stackedOn: '/w/b' },
    ];

    const onFirst = list(branches, [{ headRefName: 'b', headHash: '2', ...over }]);
    const onBase = list(branches, [
      { headRefName: 'b', headHash: '2', ...over },
      { headRefName: 'a', headHash: '1', ...over },
    ]);

    expect([onFirst, onBase].map((entries) => describeEntries(entries).find((line) => line.startsWith('c')))).toEqual([
      'c on a',
      'c on the base dev',
    ]);
  });

  it('is never on the base branch of the repository, though the project works on it', () => {
    const entries = list(
      [
        { name: 'dev', commits: commits('1') },
        { name: 'a', commits: commits('12'), stackedOn: '/w/dev' },
        { name: 'b', commits: commits('13'), stackedOn: '/w/dev' },
      ],
      [{ headRefName: 'a', baseRefName: 'dev' }],
    );

    expect({
      entries: describeEntries(entries).map((line) => line.replace(/ #\d+/, '')),
      above: listBranchesAbove(find(entries, 'dev'), entries),
    }).toEqual({
      entries: ['dev on the base dev', 'a on the base dev', 'b on the base dev'],
      above: [],
    });
  });

  it('still shows when the pull requests are based on each other, or a branch is on itself', () => {
    const circle = list(
      [{ name: 'a' }, { name: 'b' }],
      [
        { headRefName: 'a', baseRefName: 'b' },
        { headRefName: 'b', baseRefName: 'a' },
      ],
    );
    const loop = list(
      [
        { name: 'a', stackedOn: '/w/b' },
        { name: 'b', stackedOn: '/w/a' },
      ],
      [{ headRefName: 'b', headHash: 'x', state: 'merged', closedAt: '2026-01-06T10:00:00Z' }],
    );

    expect([circle, loop].map((entries) => entries.map(({ name }) => name).sort())).toEqual([
      ['a', 'b'],
      ['a', 'b'],
    ]);
    expect(findTopOfStack(find(circle, 'a'), circle)).not.toBeNull();
  });

  it.each<{ name: string; expected: string | null }>([
    { name: 'a', expected: '1 of 3 · base dev · #2 is stacked on it' },
    { name: 'b', expected: '2 of 3 · base #1 · #3 is stacked on it' },
    { name: 'c', expected: '3 of 3 · base #2 · help is stacked on it' },
    { name: 'help', expected: 'on top of #3' },
    { name: 'side', expected: null },
  ])('says where it is: $name, $expected', ({ name, expected }) => {
    const entries = list(...STACK);

    const place = describeStackPlace(find(entries, name), entries);

    expect(place && render(place)).toBe(expected);
  });

  it('says what it is based on when it is alone, or how many are stacked on it', () => {
    const alone = list([{ name: 'a' }], [{ headRefName: 'a', baseRefName: 'dev' }]);
    const several = list(
      [{ name: 'a' }, { name: 'b', stackedOn: '/w/a' }, { name: 'c', stackedOn: '/w/a' }],
      [{ headRefName: 'a', baseRefName: 'dev' }],
    );

    expect(
      [alone, several].map((entries) => {
        const place = describeStackPlace(find(entries, 'a'), entries);
        return place && render(place);
      }),
    ).toEqual(['Based on dev', 'Based on dev · 2 are stacked on it']);
  });

  it('does not say that a merged one is stacked on it', () => {
    const entries = list(
      [
        { name: 'a', commits: commits('1') },
        { name: 'b', commits: commits('12') },
      ],
      [{ headRefName: 'a' }, { headRefName: 'b', baseRefName: 'a', headHash: '2', state: 'merged', closedAt: '2026-01-06T10:00:00Z' }],
    );
    const place = describeStackPlace(find(entries, 'a'), entries);

    expect(place && render(place)).toBe('Based on dev');
  });

  it('is not on a branch of the same name in another repository', () => {
    const entries = list([{ name: 'a', repositoryId: 'api' }, { name: 'b' }], [{ headRefName: 'b', baseRefName: 'a' }]);

    expect({ below: find(entries, 'b').below, base: find(entries, 'b').base }).toEqual({ below: null, base: 'a' });
  });

  it.each([
    { name: 'a', expected: ['b', 'c', 'help'] },
    { name: 'c', expected: ['help'] },
    { name: 'help', expected: [] },
    { name: 'side', expected: [] },
  ])('has those stacked on it at any height, the nearest first: $name', ({ name, expected }) => {
    const entries = list(...STACK);

    expect(listBranchesAbove(find(entries, name), entries).map(({ entry }) => entry.name)).toEqual(expected);
  });

  it('has none stacked on it once its pull request is over, nor one that is over, nor one that is nowhere', () => {
    const over = { state: 'merged', closedAt: '2026-01-06T10:00:00Z' } as const;
    const branches = [
      { name: 'a', commits: commits('1') },
      { name: 'b', commits: commits('12'), stackedOn: '/w/a' },
      { name: 'gone', isGone: true, stackedOn: '/w/a' },
    ];
    const overBelow = list(branches, [
      { headRefName: 'a', headHash: '1', ...over },
      { headRefName: 'b', baseRefName: 'a' },
    ]);
    const overAbove = list(branches, [{ headRefName: 'a' }, { headRefName: 'b', baseRefName: 'a', headHash: '2', ...over }]);

    expect([overBelow, overAbove].map((entries) => listBranchesAbove(find(entries, 'a'), entries).length)).toEqual([0, 0]);
  });

  it('has the one under a branch that is over, or nowhere, merged into those on top of it', () => {
    const over = { state: 'merged', closedAt: '2026-01-06T10:00:00Z' } as const;
    const branches = [
      { name: 'a', commits: commits('1') },
      { name: 'b', commits: commits('12'), stackedOn: '/w/a' },
      { name: 'c', commits: commits('123'), stackedOn: '/w/b' },
      { name: 'gone', isGone: true, stackedOn: '/w/a' },
      { name: 'd', commits: commits('14'), stackedOn: '/w/gone' },
      { name: 'pushed', isGone: true },
    ];
    const entries = list(branches, [
      { headRefName: 'a' },
      { headRefName: 'b', baseRefName: 'a', headHash: '2', ...over },
      { headRefName: 'c', baseRefName: 'b' },
      { headRefName: 'pushed', baseRefName: 'c' },
    ]);

    const above = listBranchesAbove(find(entries, 'a'), entries);

    expect(above.map(({ entry, base }) => `${base} into ${entry.name}`)).toEqual(['a into c', 'c into pushed', 'a into d']);
  });

  it('is never stacked on itself, though two pull requests are based on each other', () => {
    const entries = list(
      [{ name: 'a' }, { name: 'b' }],
      [
        { headRefName: 'a', baseRefName: 'b' },
        { headRefName: 'b', baseRefName: 'a' },
      ],
    );

    const above = ['a', 'b'].map((name) => listBranchesAbove(find(entries, name), entries).map(({ entry }) => entry.name));

    expect(above).toEqual([['b'], ['a']]);
  });

  it.each([
    { name: 'a', expected: 'c' },
    { name: 'c', expected: 'c' },
    { name: 'help', expected: 'c' },
    { name: 'side', expected: 'other' },
  ])('takes the next pull request on top of its stack, or of the last one: $name, $expected', ({ name, expected }) => {
    const [branches, pullRequests = []] = STACK;
    const entries = list([...branches, { name: 'other' }], [...pullRequests, { headRefName: 'other', baseRefName: 'dev' }]);

    expect(findTopOfStack(find(entries, name), entries)?.name).toBe(expected);
  });

  it('takes no next pull request on top of one outside the project', () => {
    const [branches, pullRequests = []] = STACK;
    const entries = list(branches, [...pullRequests, { headRefName: 'mobile', baseRefName: 'c' }]);

    expect(['a', 'mobile'].map((name) => findTopOfStack(find(entries, name), entries)?.name)).toEqual(['c', 'c']);
  });

  it('takes no next pull request without an open one', () => {
    const entries = list([{ name: 'a' }], [{ headRefName: 'a', state: 'closed', closedAt: '2026-01-06T10:00:00Z' }]);

    expect(findTopOfStack(find(entries, 'a'), entries)).toBeNull();
  });
});

describe('a pull request outside the project', () => {
  const [branches, pullRequests = []] = STACK;
  const OUTSIDE = {
    number: 9,
    headRefName: 'mobile',
    baseRefName: 'c',
    headHash: 'f'.repeat(40),
    url: 'https://github.com/acme/demo/pull/9',
  };
  const entries = list(branches, [...pullRequests, OUTSIDE, { number: 10, headRefName: 'above', baseRefName: 'mobile', headHash: 'e' }]);

  it('is in the stack, with its address for a key', () => {
    const { key, worktreePath, label } = find(entries, 'mobile');

    expect(describeEntries(entries).slice(2)).toEqual([
      'c #3 on b',
      'help on c',
      'mobile #9 on c',
      'above #10 on mobile',
      'side on the base dev',
    ]);
    expect({ key, worktreePath, label }).toEqual({ key: OUTSIDE.url, worktreePath: null, label: 'mobile' });
    expect(listBranchesAbove(find(entries, 'c'), entries).map(({ entry }) => entry.name)).toEqual(['help', 'mobile', 'above']);
  });

  it('has its changes read on GitHub, against the last commit of the one below when that one is outside too', () => {
    const read = generateFacts(...STACK).branches;

    expect(['mobile', 'above'].map((name) => findChangesPlace(find(entries, name), entries, read))).toEqual([
      { outside: { repositoryId: 'default', headHash: 'f'.repeat(40) }, stackedOn: { name: 'c' } },
      { outside: { repositoryId: 'default', headHash: 'e' }, stackedOn: { name: 'mobile', headHash: 'f'.repeat(40) } },
    ]);
  });

  it('is still the same one once its branch has a worktree, which comes first among the others', () => {
    const tracked = list([...branches, { name: 'mobile' }], [...pullRequests, OUTSIDE]);
    const own = generateBranchEntry({ key: OUTSIDE.url });

    expect([
      findEntry(entries, OUTSIDE.url)?.worktreePath,
      findEntry(tracked, OUTSIDE.url)?.worktreePath,
      findEntry([...tracked, own], OUTSIDE.url),
      findEntry(tracked, null),
    ]).toEqual([null, '/w/mobile', own, undefined]);
  });

  it('takes its comments along once its branch has a worktree', () => {
    const tracked = list([...branches, { name: 'mobile' }], [...pullRequests, OUTSIDE]);
    const onMobile = generateReviewComment({ worktreePath: OUTSIDE.url });
    const comments = [onMobile, generateReviewComment({ worktreePath: '/w/a' })];

    const moved = moveToWorktrees(comments, tracked);

    expect(moved).toEqual([{ ...onMobile, worktreePath: '/w/mobile' }, comments[1]]);
    expect(
      [moveToWorktrees(comments, entries), moveToWorktrees(moved, tracked)].map((same, index) => same === [comments, moved][index]),
    ).toEqual([true, true]);
  });

  it('is not one in another repository whose branch has the same name', () => {
    const facts = generateFacts([{ name: 'a' }, { name: 'b', repositoryId: 'api' }]);

    const listed = listBranchEntries({
      ...facts,
      pullRequests: [{ repositoryId: 'api', pullRequests: [generateBranchPullRequest({ headRefName: 'a' })] }],
    });

    expect(listed.map(({ name, worktreePath }) => `${name} ${worktreePath ?? 'outside'}`)).toEqual(['a /w/a', 'b /w/b', 'a outside']);
  });
});

describe('the place of the changes', () => {
  it.each([
    { name: 'a', expected: { worktreePath: '/w/a' } },
    { name: 'b', expected: { worktreePath: '/w/b', stackedOn: { name: 'a' } } },
    { name: 'help', expected: { worktreePath: '/w/help', stackedOn: { name: 'c' } } },
  ])('is a worktree, with the branch below it: $name', ({ name, expected }) => {
    const { branches } = generateFacts(...STACK);
    const entries = list(...STACK);

    expect(findChangesPlace(find(entries, name), entries, branches)).toEqual(expected);
  });

  it('is the worktree alone until git tells the base branch of the repository', () => {
    const { project, pullRequests } = generateFacts(...STACK);
    const entries = listBranchEntries({ project, branches: undefined, pullRequests });

    expect(findChangesPlace(find(entries, 'b'), entries, undefined)).toEqual({ worktreePath: '/w/b' });
  });
});

describe('the dropdown of the branches', () => {
  const over = { state: 'merged', closedAt: '2026-01-06T10:00:00Z' } as const;
  const [branches, pullRequests = []] = STACK;
  const entries = list(
    [...branches, { name: 'done', commits: commits('7') }],
    [...pullRequests, { number: 7, title: 'Rules of the Board', headRefName: 'done', headHash: '7', ...over }],
  );
  const describeGroups = (tab: Parameters<typeof listBranchGroups>[1]) =>
    listBranchGroups(entries, tab).map(
      ({ id, isLabelHidden, options }) => `${id}${isLabelHidden ? '' : ' (named)'}: ${options.map(({ name }) => name).join(' ')}`,
    );

  it('has each branch in one tab, the open pull requests before those that are over', () => {
    expect({ prs: describeGroups('pull-requests'), others: describeGroups('branches'), all: describeGroups(null) }).toEqual({
      prs: ['open: a b c', 'over (named): done'],
      others: ['branches: help side'],
      all: ['branches: a b c help side done'],
    });
    expect(entries.map(findBranchTab)).toEqual([
      ...Array.from({ length: 3 }, () => 'pull-requests'),
      'branches',
      'branches',
      'pull-requests',
    ]);
  });

  it('has no group without a branch', () => {
    expect(listBranchGroups([], 'pull-requests')).toEqual([]);
  });

  it.each([
    { search: '', count: 6 },
    { search: '#7', count: 1 },
    { search: '7', count: 1 },
    { search: '  board  RULES ', count: 1 },
    { search: 'help', count: 1 },
    { search: 'help board', count: 0 },
  ])('finds "$search" in the number, the title and the branch: $count', ({ search, count }) => {
    expect(searchEntries(entries, search)).toHaveLength(count);
  });

  it('finds the repository when there are several', () => {
    const several = list([{ name: 'a' }, { name: 'b', repositoryId: 'api', repositoryName: 'the-api' }]);

    expect(searchEntries(several, 'the-api').map(({ name }) => name)).toEqual(['b']);
  });

  it.each<{
    what: string;
    entry: Partial<BranchEntry>;
    counts?: Partial<Parameters<typeof describeEntryFacts>[1]>;
    expected: string | null;
  }>([
    { what: 'its commits', entry: { commitCount: 2 }, counts: { uncommittedCount: 3 }, expected: '2 commits' },
    { what: 'its only commit', entry: { commitCount: 1 }, expected: '1 commit' },
    { what: 'its files, before a commit', entry: {}, counts: { uncommittedCount: 3 }, expected: '3 files not committed' },
    { what: 'its only file', entry: {}, counts: { uncommittedCount: 1 }, expected: '1 file not committed' },
    { what: 'nothing', entry: {}, expected: null },
    { what: 'its comments', entry: { commitCount: 1 }, counts: { commentCount: 2 }, expected: '2 comments · 1 commit' },
    {
      what: 'its comments only, with a pull request',
      entry: { commitCount: 1, pullRequest: generateBranchPullRequest() },
      counts: { commentCount: 1, uncommittedCount: 3 },
      expected: '1 comment',
    },
    { what: 'its repository', entry: { repositoryName: 'api', commitCount: 1 }, expected: 'api · 1 commit' },
    {
      what: 'that it is outside the project',
      entry: { worktreePath: null, pullRequest: generateBranchPullRequest() },
      counts: { commentCount: 1 },
      expected: '1 comment · Outside this project',
    },
  ])('says $what beside a branch', ({ entry, counts, expected }) => {
    const facts = describeEntryFacts(
      { ...find(entries, 'side'), commitCount: 0, ...entry },
      { commentCount: 0, uncommittedCount: 0, ...counts },
    );

    expect(facts && render(facts)).toBe(expected);
  });

  it.each<{ entry: Partial<BranchEntry>; expected: string | null }>([
    { entry: {}, expected: null },
    { entry: { isAgentHere: true }, expected: 'Agent here' },
    { entry: { isAgentHere: true, isGone: true }, expected: 'Worktree gone' },
    { entry: { isAgentHere: true, isGone: true, pullRequest: generateBranchPullRequest({ checks: 'passed' }) }, expected: 'CI passed' },
  ])('shows one state: $expected', ({ entry, expected }) => {
    const state = describeEntryState({ ...find(entries, 'side'), ...entry });

    expect(state && render(state.label)).toBe(expected);
  });

  it('counts the other branches that need the user: a failed CI, or comments to send', () => {
    const failed = list(
      branches,
      pullRequests.map((pullRequest) => ({ ...pullRequest, checks: 'failed' as const })),
    );
    const count = (from: readonly BranchEntry[], name: string, commented: string[]) =>
      countBranchesToSee(from, { chosen: find(from, name), commentCounts: new Map(commented.map((other) => [`/w/${other}`, 1])) });

    expect({
      failed: count(failed, 'a', []),
      failedAndCommented: count(failed, 'a', ['b', 'side']),
      own: count(entries, 'side', ['side']),
      none: count(entries, 'a', []),
      overAndFailed: countBranchesToSee(list([{ name: 'a' }, { name: 'b' }], [{ headRefName: 'b', checks: 'failed', ...over }]), {
        chosen: find(list([{ name: 'a' }]), 'a'),
        commentCounts: new Map(),
      }),
    }).toEqual({ failed: 2, failedAndCommented: 3, own: 0, none: 0, overAndFailed: 0 });
  });
});

describe('a branch for the agent', () => {
  it('has the number of its open pull request only', () => {
    const entries = list(
      [{ name: 'a' }, { name: 'b' }],
      [
        { number: 1, headRefName: 'a' },
        { number: 2, headRefName: 'b', state: 'merged', closedAt: '2026-01-06T10:00:00Z' },
      ],
    );

    expect(entries.map(describeRequestedBranch)).toEqual([
      { name: 'a', worktreePath: '/w/a', number: 1 },
      { name: 'b', worktreePath: '/w/b', number: null },
    ]);
  });

  it('has no worktree once it is deleted', () => {
    const entries = list([{ name: 'a', isGone: true }], [{ number: 1, headRefName: 'a' }]);

    expect(entries.map(describeRequestedBranch)).toEqual([{ name: 'a', worktreePath: null, number: 1 }]);
  });
});
