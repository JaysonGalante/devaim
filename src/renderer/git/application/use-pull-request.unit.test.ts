import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { BranchChanges, BranchPullRequest, Project } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateBranchChanges, generateBranchCommit } from '#test-support/generators/branch-changes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import type { ReadFailure } from '../domain/changes.ts';
import { usePullRequest } from './use-pull-request.ts';

const OWN = '/worktrees/own';
const SIDE = '/worktrees/side';
const PROJECT = generateProject({ worktreePath: OWN, type: 'free' });
const PULL_REQUEST = generateBranchPullRequest();
const READING = { kind: 'reading' };
const MINUTE = 60;

const withCommits = (...hashes: string[]): BranchChanges =>
  generateBranchChanges({
    committed: { files: [], commits: hashes.map((hash) => generateBranchCommit({ hash })), hasOlderCommits: false },
  });

// Vue Query answers through timers: the clock is the one of the test.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
});

async function wait(seconds: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(seconds * 1000 + 1);
  await nextTick();
}

// The pull request of PROJECT, whose branch has a commit. GitHub answers when the test says so.
async function setUpPullRequest({ isShownFirst = true, projects = [PROJECT] }: { isShownFirst?: boolean; projects?: Project[] } = {}) {
  const { call, answers } = answerWhenTold<[string, string?], BranchPullRequest[] | null>();
  const devaim = createFakeDevaim({ fetchPullRequests: call, openExternal: () => Promise.resolve() });
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, projects);
  const [worktreePath, isShown] = [shallowRef(OWN), shallowRef(isShownFirst)];
  const changes = shallowRef<BranchChanges | undefined>(withCommits('a'));
  const changesFailure = shallowRef<ReadFailure>({ error: null, count: 0 });
  const read = await app.mountComposable(() => usePullRequest(PROJECT.id, { worktreePath, changes, changesFailure }, () => isShown.value));
  await wait(0);
  const answer = async (index: number, pullRequests: BranchPullRequest[] | null | Error) => {
    if (pullRequests instanceof Error) answers[index]?.reject(pullRequests);
    else answers[index]?.resolve(pullRequests);
    await wait(0);
  };
  return { read, devaim, call, worktreePath, isShown, changes, changesFailure, answer, countReads: () => call.mock.calls.length };
}

describe('the pull request of the branch', () => {
  it('is read as the tab shows, then a minute after each read, and never while it is hidden', async () => {
    const { isShown, answer, countReads } = await setUpPullRequest({ isShownFirst: false });
    await wait(3 * MINUTE);
    const whileHidden = countReads();

    isShown.value = true;
    await wait(0);
    await answer(0, [PULL_REQUEST]);
    const onShow = countReads();
    await wait(MINUTE - 1);
    const beforeAMinute = countReads();
    await wait(1);
    const afterAMinute = countReads();
    await answer(1, [PULL_REQUEST]);
    isShown.value = false;
    await wait(3 * MINUTE);
    const onceHidden = countReads();
    isShown.value = true;
    await wait(0);

    expect({ whileHidden, onShow, beforeAMinute, afterAMinute, onceHidden, onNextShow: countReads() }).toEqual({
      whileHidden: 0,
      onShow: 1,
      beforeAMinute: 1,
      afterAMinute: 2,
      onceHidden: 2,
      onNextShow: 3,
    });
  });

  it('is read while the window is in the background, as the agent goes on there', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const { answer, countReads } = await setUpPullRequest();
    await answer(0, []);

    await wait(MINUTE);

    expect(countReads()).toBe(2);
    visibility.mockRestore();
  });

  it('is not read once the project is deleted', async () => {
    const { countReads } = await setUpPullRequest({ projects: [] });

    await wait(3 * MINUTE);

    expect(countReads()).toBe(0);
  });

  it.each<{ what: string; before: BranchChanges | undefined; after: BranchChanges | undefined; isRead: boolean }>([
    { what: 'a new commit', before: withCommits('a'), after: withCommits('a', 'b'), isRead: true },
    { what: 'an amend of its last commit', before: withCommits('a', 'b'), after: withCommits('a', 'c'), isRead: true },
    { what: 'its first commit', before: withCommits(), after: withCommits('a'), isRead: true },
    { what: 'the same commits', before: withCommits('a'), after: withCommits('a'), isRead: false },
    { what: 'its changes read for the first time', before: undefined, after: withCommits('a'), isRead: false },
    { what: 'its base branch found again', before: generateBranchChanges({ committed: null }), after: withCommits('a'), isRead: false },
  ])('is read again when the branch gets $what: $isRead', async ({ before, after, isRead }) => {
    const { changes, answer, countReads } = await setUpPullRequest();
    changes.value = before;
    await wait(0);
    await answer(0, [PULL_REQUEST]);
    await answer(1, [PULL_REQUEST]);
    const readsBefore = countReads();

    changes.value = after;
    await wait(0);

    expect(countReads() - readsBefore).toBe(isRead ? 1 : 0);
  });

  it('is read afresh for a commit, even while an older read runs', async () => {
    const { read, changes, answer } = await setUpPullRequest();
    await answer(0, []);
    await wait(MINUTE);

    changes.value = withCommits('a', 'b');
    await wait(0);
    await answer(2, [PULL_REQUEST]);
    await answer(1, []);

    expect(read.offer.value).toEqual({ kind: 'opened', pullRequest: PULL_REQUEST });
  });

  it('is not read for a commit while the tab is hidden', async () => {
    const { changes, isShown, answer, countReads } = await setUpPullRequest();
    await answer(0, [PULL_REQUEST]);
    isShown.value = false;

    changes.value = withCommits('a', 'b');
    await wait(0);

    expect(countReads()).toBe(1);
  });

  it('is that of the branch on screen, and shows at once on the way back', async () => {
    const { read, call, worktreePath, answer } = await setUpPullRequest();
    await answer(0, [PULL_REQUEST]);

    worktreePath.value = SIDE;
    await wait(0);
    const whileRead = read.offer.value;
    await answer(1, []);
    const onSide = read.offer.value;
    worktreePath.value = OWN;
    await wait(0);

    expect({ calls: call.mock.calls, whileRead, onSide, onTheWayBack: read.offer.value }).toEqual({
      calls: [
        [PROJECT.id, OWN],
        [PROJECT.id, SIDE],
        [PROJECT.id, OWN],
      ],
      whileRead: READING,
      onSide: { kind: 'missing' },
      onTheWayBack: { kind: 'opened', pullRequest: PULL_REQUEST },
    });
  });

  it('is being read until GitHub answers for the first time, not when it is read again', async () => {
    const { read, answer } = await setUpPullRequest();
    const atFirst = read.offer.value;
    await answer(0, [PULL_REQUEST]);

    await wait(MINUTE);

    expect({ atFirst, onNextRead: read.offer.value }).toEqual({
      atFirst: READING,
      onNextRead: { kind: 'opened', pullRequest: PULL_REQUEST },
    });
  });

  it('is not being read once GitHub could not be, nor while it is tried again', async () => {
    const { read, answer } = await setUpPullRequest();
    await answer(0, new Error('HTTP 502'));
    const onceFailed = read.offer.value;

    await wait(MINUTE);

    expect({ onceFailed, whileTriedAgain: read.offer.value }).toEqual({ onceFailed: null, whileTriedAgain: null });
  });

  it('is being read until the changes are too, as they tell whether the branch went on, unless they cannot be read', async () => {
    const { read, changes, changesFailure, answer } = await setUpPullRequest();
    changes.value = undefined;
    await answer(0, []);
    const withoutChanges = read.offer.value;

    changesFailure.value = { error: new Error('fatal'), count: 1 };

    expect({ withoutChanges, onceFailed: read.offer.value }).toEqual({ withoutChanges: READING, onceFailed: null });
  });

  it('is not offered in a DRI project', async () => {
    const { read, answer } = await setUpPullRequest({ projects: [{ ...PROJECT, type: 'dri' }] });

    await answer(0, []);

    expect(read.offer.value).toBeNull();
  });

  it('is nothing when the repository is not on GitHub', async () => {
    const { read, answer } = await setUpPullRequest();

    await answer(0, null);

    expect({ offer: read.offer.value, error: read.failure.value.error }).toEqual({ offer: null, error: null });
  });

  it('stays as last read when GitHub cannot be read, with the reason, until a read works', async () => {
    const { read, answer } = await setUpPullRequest();
    const beforeFirstRead = read.readAt.value;
    const readAt = Date.now();
    await answer(0, [PULL_REQUEST]);
    const reason = new Error('HTTP 502');

    await wait(MINUTE);
    await answer(1, reason);
    const onceFailed = { offer: read.offer.value, failure: read.failure.value, age: read.readAt.value - readAt };
    await wait(MINUTE);
    await answer(2, []);

    expect({ beforeFirstRead, onceFailed, after: { offer: read.offer.value, error: read.failure.value.error } }).toEqual({
      beforeFirstRead: 0,
      onceFailed: { offer: { kind: 'opened', pullRequest: PULL_REQUEST }, failure: { error: reason, count: 1 }, age: 0 },
      after: { offer: { kind: 'missing' }, error: null },
    });
  });

  it('has the user wait for the first read and for Refresh, not for the reads between', async () => {
    const { read, answer, countReads } = await setUpPullRequest();
    const onFirst = read.isWaiting.value;
    await answer(0, [PULL_REQUEST]);
    const onceRead = read.isWaiting.value;
    await wait(MINUTE);
    const between = read.isWaiting.value;

    const refreshed = read.refresh();
    await wait(0);
    const onRefresh = { isWaiting: read.isWaiting.value, reads: countReads() };
    await answer(2, []);
    await refreshed;

    expect({ onFirst, onceRead, between, onRefresh, after: read.isWaiting.value, offer: read.offer.value }).toEqual({
      onFirst: true,
      onceRead: false,
      between: false,
      onRefresh: { isWaiting: true, reads: 3 },
      after: false,
      offer: { kind: 'missing' },
    });
  });

  it('opens in the browser', async () => {
    const { read, devaim } = await setUpPullRequest();

    read.open(PULL_REQUEST.url);

    expect(devaim.openExternal.mock.calls).toEqual([[PULL_REQUEST.url]]);
  });
});
