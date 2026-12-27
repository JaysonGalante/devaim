import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { Project, ProjectBranch, RepositoryPullRequests } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProjectBranch } from '#test-support/generators/branch-changes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useProjectBranches } from './use-project-branches.ts';

const OWN = '/worktrees/own';
const SIDE = '/worktrees/side';
const PROJECT = generateProject({
  repositoryId: 'default',
  branch: 'dev-1',
  worktreePath: OWN,
  branches: [{ branch: 'dev-1-side', worktreePath: SIDE, repositoryId: 'default', isAgentActive: false }],
});
const ALONE: Project = { ...PROJECT, branches: [] };
const OWN_BRANCH = generateProjectBranch({ worktreePath: OWN, name: 'dev-1' });
const SIDE_BRANCH = generateProjectBranch({ worktreePath: SIDE, name: 'dev-1-side', stackedOn: OWN });
const PULL_REQUEST = generateBranchPullRequest({ headRefName: 'dev-1' });
const OUTSIDE = generateBranchPullRequest({ headRefName: 'dev-1-mobile', baseRefName: 'dev-1' });
const MINUTE = 60;

// Vue Query answers through timers: the clock is the one of the test.
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
});

async function wait(seconds: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(seconds * 1000 + 1);
  await nextTick();
}

const onGithub = (...pullRequests: RepositoryPullRequests['pullRequests']): RepositoryPullRequests[] => [
  { repositoryId: 'default', pullRequests },
];

// The branches of PROJECT. git and GitHub answer when the test says so.
async function setUpBranches({ isShownFirst = true, project = PROJECT }: { isShownFirst?: boolean; project?: Project | null } = {}) {
  const git = answerWhenTold<[string], ProjectBranch[]>();
  const github = answerWhenTold<[string], RepositoryPullRequests[]>();
  const devaim = createFakeDevaim({ fetchBranches: git.call, fetchPullRequests: github.call });
  const app = createScreenApp({ devaim });
  const projectsKey = projectsQuery(devaim).queryKey;
  app.data.queryClient.setQueryData(projectsKey, project ? [project] : []);
  const isShown = shallowRef(isShownFirst);
  const branches = await app.mountComposable(() => useProjectBranches(PROJECT.id, () => isShown.value));
  await wait(0);
  const answer =
    <Answer>({ answers }: { answers: Array<{ resolve: (answer: Answer) => void; reject: (error: Error) => void }> }) =>
    async (index: number, given: Answer | Error) => {
      if (given instanceof Error) answers[index]?.reject(given);
      else answers[index]?.resolve(given);
      await wait(0);
    };
  return {
    branches,
    isShown,
    answerGit: answer(git),
    answerGithub: answer(github),
    countReads: () => ({ git: git.answers.length, github: github.answers.length }),
    writeProject: async (next: Project) => {
      app.data.queryClient.setQueryData(projectsKey, [next]);
      await wait(0);
    },
  };
}

type SetUp = Awaited<ReturnType<typeof setUpBranches>>;

const describeChoice = ({ branches }: SetUp) => ({ key: branches.chosenKey.value, name: branches.chosen.value?.name });

describe('the branches of a project and their pull requests', () => {
  it('are read as the tab shows, then a minute after each read, and never while it is hidden', async () => {
    const { isShown, answerGit, answerGithub, countReads } = await setUpBranches({ isShownFirst: false });
    await wait(3 * MINUTE);
    const whileHidden = countReads();

    isShown.value = true;
    await wait(0);
    await answerGit(0, [OWN_BRANCH]);
    await answerGithub(0, []);
    await wait(MINUTE - 1);
    const beforeAMinute = countReads();
    await wait(1);
    const afterAMinute = countReads();
    await answerGit(1, [OWN_BRANCH]);
    await answerGithub(1, []);
    isShown.value = false;
    await wait(3 * MINUTE);
    const onceHidden = countReads();
    isShown.value = true;
    await wait(0);

    const both = (count: number) => ({ git: count, github: count });
    expect({ whileHidden, beforeAMinute, afterAMinute, onceHidden, onNextShow: countReads() }).toEqual({
      whileHidden: both(0),
      beforeAMinute: both(1),
      afterAMinute: both(2),
      onceHidden: both(2),
      onNextShow: both(3),
    });
  });

  it('are read while the window is in the background, as the agent goes on there', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const { answerGit, answerGithub, countReads } = await setUpBranches();
    await answerGit(0, []);
    await answerGithub(0, []);

    await wait(MINUTE);

    expect(countReads()).toEqual({ git: 2, github: 2 });
    visibility.mockRestore();
  });

  it('are not read once the project is deleted', async () => {
    const { branches, countReads } = await setUpBranches({ project: null });

    await wait(3 * MINUTE);

    expect({ reads: countReads(), entries: branches.entries.value, chosen: branches.chosen.value, place: branches.place.value }).toEqual({
      reads: { git: 0, github: 0 },
      entries: [],
      chosen: undefined,
      place: null,
    });
  });

  it('are read again when asked, even while an older read runs, but not while the tab is hidden', async () => {
    const { branches, isShown, countReads, answerGit, answerGithub } = await setUpBranches();
    await answerGit(0, [OWN_BRANCH]);
    await answerGithub(0, []);
    await wait(MINUTE);
    branches.readAgain();
    await wait(0);
    const asked = countReads();
    await answerGithub(2, onGithub(PULL_REQUEST));
    await answerGithub(1, []);
    const { pullRequest } = branches.chosen.value ?? {};
    isShown.value = false;

    branches.readAgain();
    await wait(0);

    expect({ asked, pullRequest, whileHidden: countReads() }).toEqual({
      asked: { git: 3, github: 3 },
      pullRequest: PULL_REQUEST,
      whileHidden: { git: 3, github: 3 },
    });
  });

  it.each([
    { what: 'another name', next: [{ ...OWN_BRANCH, name: 'feat/renamed' }], isRead: true },
    { what: 'a commit only', next: [{ ...OWN_BRANCH, commits: [{ hash: 'a', committedAt: '' }] }], isRead: false },
  ])('are read on GitHub again when a branch gets $what: $isRead', async ({ next, isRead }) => {
    const { branches, answerGit, answerGithub, countReads } = await setUpBranches();
    await answerGit(0, [OWN_BRANCH]);
    await answerGithub(0, []);
    const { github: before } = countReads();
    void branches.github.refresh();
    await wait(0);
    await answerGithub(1, []);

    await answerGit(1, next);

    expect(countReads().github - before - 1).toBe(isRead ? 1 : 0);
  });
});

describe('the branch that the user looks at', () => {
  it('is the one of the project, until they choose another one, which is kept in another window', async () => {
    const first = await setUpBranches();
    const atFirst = describeChoice(first);

    first.branches.chosenKey.value = SIDE;
    const onceChosen = describeChoice(first);

    expect({ atFirst, onceChosen, later: describeChoice(await setUpBranches()) }).toEqual({
      atFirst: { key: OWN, name: 'dev-1' },
      onceChosen: { key: SIDE, name: 'dev-1-side' },
      later: { key: SIDE, name: 'dev-1-side' },
    });
  });

  it('is again the one of the project once the one chosen left the list, and stays so if that one comes back', async () => {
    const setUp = await setUpBranches();
    setUp.branches.chosenKey.value = SIDE;

    await setUp.writeProject(ALONE);
    const onceGone = { ...describeChoice(setUp), hasSeveral: setUp.branches.hasSeveral.value };
    await setUp.writeProject(PROJECT);

    expect({ onceGone, onceBack: { ...describeChoice(setUp), hasSeveral: setUp.branches.hasSeveral.value } }).toEqual({
      onceGone: { key: OWN, name: 'dev-1', hasSeveral: false },
      onceBack: { key: OWN, name: 'dev-1', hasSeveral: true },
    });
  });

  it('can be a pull request outside the project, which stays once it is merged, until the user goes elsewhere', async () => {
    const setUp = await setUpBranches();
    const { branches, answerGithub } = setUp;
    await answerGithub(0, onGithub(OUTSIDE));

    branches.chosenKey.value = OUTSIDE.url;
    const onceChosen = describeChoice(setUp);
    await wait(MINUTE);
    await answerGithub(1, onGithub());
    const onceMerged = { ...describeChoice(setUp), isListed: branches.entries.value.length > 2 };
    branches.chosenKey.value = SIDE;
    branches.chosenKey.value = OUTSIDE.url;

    expect({ onceChosen, onceMerged, onTheWayBack: describeChoice(setUp).key }).toEqual({
      onceChosen: { key: OUTSIDE.url, name: 'dev-1-mobile' },
      onceMerged: { key: OUTSIDE.url, name: 'dev-1-mobile', isListed: false },
      onTheWayBack: OUTSIDE.url,
    });
  });

  it('is still the same pull request once its branch has a worktree, and after a merge too', async () => {
    const setUp = await setUpBranches();
    const { branches, answerGit, answerGithub } = setUp;
    await answerGit(0, [OWN_BRANCH, SIDE_BRANCH]);
    await answerGithub(0, onGithub(OUTSIDE));
    branches.chosenKey.value = OUTSIDE.url;
    const mobile = { branch: 'dev-1-mobile', worktreePath: '/worktrees/mobile', repositoryId: 'default', isAgentActive: false };
    await setUp.writeProject({ ...PROJECT, branches: [...(PROJECT.branches ?? []), mobile] });
    const onceTracked = { ...describeChoice(setUp), place: branches.place.value };

    await wait(MINUTE);
    await answerGithub(1, onGithub());

    const { worktreePath } = branches.chosen.value ?? {};
    expect({ onceTracked, onceMerged: { ...describeChoice(setUp), worktreePath } }).toEqual({
      onceTracked: {
        key: OUTSIDE.url,
        name: 'dev-1-mobile',
        place: { worktreePath: '/worktrees/mobile', stackedOn: { name: 'dev-1' } },
      },
      onceMerged: { key: OUTSIDE.url, name: 'dev-1-mobile', worktreePath: '/worktrees/mobile' },
    });
  });

  it('is not one outside the project in another window: devaim would have to wait for GitHub', async () => {
    const { branches, answerGithub } = await setUpBranches();
    branches.chosenKey.value = SIDE;
    await answerGithub(0, onGithub(OUTSIDE));
    branches.chosenKey.value = OUTSIDE.url;

    expect(describeChoice(await setUpBranches()).key).toBe(SIDE);
  });

  it('has no choice in a project with one branch, though a pull request is stacked on it', async () => {
    const { branches, answerGithub } = await setUpBranches({ project: ALONE });

    await answerGithub(0, onGithub(OUTSIDE));

    expect({ hasSeveral: branches.hasSeveral.value, entries: branches.entries.value.length }).toEqual({ hasSeveral: false, entries: 2 });
  });
});

describe('which branches are stacked', () => {
  it.each([
    { what: 'answer', git: [OWN_BRANCH, SIDE_BRANCH], github: onGithub() },
    { what: 'fail', git: new Error('fatal'), github: new Error('offline') },
  ])('is known once git and GitHub $what', async ({ git, github }) => {
    const [gitLast, githubLast] = [await setUpBranches(), await setUpBranches()];
    await gitLast.answerGithub(0, github);
    await githubLast.answerGit(0, git);
    const before = [gitLast, githubLast].map(({ branches }) => branches.isStackRead.value);

    await gitLast.answerGit(0, git);
    await githubLast.answerGithub(0, github);

    const after = [gitLast, githubLast].map(({ branches }) => branches.isStackRead.value);
    expect({ before, after }).toEqual({ before: [false, false], after: [true, true] });
  });
});

describe('the place of its changes', () => {
  it('waits for git to tell the branch below, when there are several', async () => {
    const { branches, answerGit } = await setUpBranches();
    branches.chosenKey.value = SIDE;
    const before = branches.place.value;

    await answerGit(0, [OWN_BRANCH, SIDE_BRANCH]);

    expect({ before, after: branches.place.value }).toEqual({
      before: null,
      after: { worktreePath: SIDE, stackedOn: { name: 'dev-1' } },
    });
  });

  it('is its worktree when git cannot tell, and at once in a project with one branch', async () => {
    const several = await setUpBranches();
    await several.answerGit(0, new Error('fatal'));
    const alone = await setUpBranches({ project: ALONE });

    expect([several, alone].map(({ branches }) => branches.place.value)).toEqual([{ worktreePath: OWN }, { worktreePath: OWN }]);
  });
});

describe('GitHub', () => {
  const readState = ({ branches: { github } }: SetUp) => ({
    isRead: github.isRead.value,
    isOnGithub: github.isOnGithub.value,
    isWaiting: github.isWaiting.value,
  });

  it('has the user wait for its first read and for Refresh, not for the reads between', async () => {
    const setUp = await setUpBranches();
    const { branches, answerGit, answerGithub, countReads } = setUp;
    await answerGit(0, [OWN_BRANCH]);
    const onFirst = readState(setUp);
    await answerGithub(0, onGithub());
    const onceRead = readState(setUp);
    await wait(MINUTE);
    const between = readState(setUp);

    const refreshed = branches.github.refresh();
    await wait(0);
    const onRefresh = { ...readState(setUp), reads: countReads() };
    await answerGithub(2, onGithub());
    await refreshed;

    const read = { isRead: true, isOnGithub: true, isWaiting: false };
    expect({ onFirst, onceRead, between, onRefresh, after: readState(setUp) }).toEqual({
      onFirst: { isRead: false, isOnGithub: false, isWaiting: true },
      onceRead: read,
      between: read,
      onRefresh: { ...read, isWaiting: true, reads: { git: 3, github: 3 } },
      after: read,
    });
  });

  it.each([
    { what: 'another repository only', answer: [{ repositoryId: 'api', pullRequests: [] }], hasRepository: true },
    { what: 'no repository', answer: [], hasRepository: false },
  ])('does not have the repository of the branch when it answers for $what', async ({ answer, hasRepository }) => {
    const setUp = await setUpBranches();

    await setUp.answerGithub(0, answer);

    expect({ ...readState(setUp), hasRepository: setUp.branches.github.hasRepository.value }).toEqual({
      isRead: true,
      isOnGithub: false,
      isWaiting: false,
      hasRepository,
    });
  });

  it('stays as last read when it cannot be read, with the reason, until a read works', async () => {
    const setUp = await setUpBranches();
    const { branches, answerGithub } = setUp;
    const beforeFirstRead = branches.github.readAt.value;
    const readAt = Date.now();
    await answerGithub(0, onGithub(PULL_REQUEST));
    const reason = new Error('HTTP 502');
    const readAll = () => ({ pullRequest: branches.chosen.value?.pullRequest ?? null, failure: branches.github.failure.value });

    await wait(MINUTE);
    await answerGithub(1, reason);
    const onceFailed = { ...readAll(), age: branches.github.readAt.value - readAt };
    await wait(MINUTE);
    await answerGithub(2, onGithub());

    expect({ beforeFirstRead, onceFailed, after: readAll() }).toEqual({
      beforeFirstRead: 0,
      onceFailed: { pullRequest: PULL_REQUEST, failure: { error: reason, count: 1 }, age: 0 },
      after: { pullRequest: null, failure: { error: null, count: 1 } },
    });
  });
});
