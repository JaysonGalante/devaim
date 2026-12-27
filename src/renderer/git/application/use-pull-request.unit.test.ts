import { describe, expect, it, vi } from 'vitest';
import { computed, nextTick, ref, shallowRef } from 'vue';
import type { BranchChanges, ProjectType } from '#shared/contract';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateBranchChanges, generateBranchCommit } from '#test-support/generators/branch-changes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import type { ReadFailure } from '../domain/changes.ts';
import { listBranchEntries } from '../domain/project-branches.ts';
import type { PullRequestOffer } from '../domain/pull-requests.ts';
import { usePullRequest } from './use-pull-request.ts';

const PULL_REQUEST = generateBranchPullRequest({ headRefName: 'dev-1' });
const OPENED: PullRequestOffer = { kind: 'opened', pullRequest: PULL_REQUEST };
const FAILED: ReadFailure = { error: new Error('HTTP 502'), count: 1 };

const withCommits = (...hashes: string[]): BranchChanges =>
  generateBranchChanges({
    committed: { files: [], commits: hashes.map((hash) => generateBranchCommit({ hash })), hasOlderCommits: false },
  });

// The pull request of a branch with a commit, as GitHub is read.
async function setUpPullRequest({ type = 'free', pullRequests = [PULL_REQUEST] }: { type?: ProjectType; pullRequests?: object[] } = {}) {
  const project = shallowRef(generateProject({ type, branch: 'dev-1', repositoryId: 'default', branches: [] }));
  const [isRead, isOnGithub, failure] = [ref(true), ref(true), shallowRef<ReadFailure>({ error: null, count: 0 })];
  const chosen = computed(() =>
    listBranchEntries({
      project: project.value,
      branches: undefined,
      pullRequests: isRead.value ? [{ repositoryId: 'default', pullRequests: pullRequests as [] }] : undefined,
    }).at(0),
  );
  const github = {
    isRead,
    hasRepository: isOnGithub,
    isOnGithub,
    failure,
    isWaiting: ref(false),
    readAt: ref(0),
    refresh: () => Promise.resolve(),
  };
  const readAgain = vi.fn();
  const changes = shallowRef<BranchChanges | undefined>(withCommits('a'));
  const changesFailure = shallowRef<ReadFailure>({ error: null, count: 0 });
  const devaim = createFakeDevaim({ openExternal: () => Promise.resolve() });
  const read = await createScreenApp({ devaim }).mountComposable(() =>
    usePullRequest({ project, chosen, github, readAgain }, { changes, changesFailure }),
  );
  return { read, devaim, readAgain, changes, changesFailure, isRead, isOnGithub, failure };
}

describe('the pull request of the branch', () => {
  it.each<{ what: string; before: BranchChanges | undefined; after: BranchChanges | undefined; isRead: boolean }>([
    { what: 'a new commit', before: withCommits('a'), after: withCommits('a', 'b'), isRead: true },
    { what: 'an amend of its last commit', before: withCommits('a', 'b'), after: withCommits('a', 'c'), isRead: true },
    { what: 'its first commit', before: withCommits(), after: withCommits('a'), isRead: true },
    { what: 'the same commits', before: withCommits('a'), after: withCommits('a'), isRead: false },
    { what: 'its changes read for the first time', before: undefined, after: withCommits('a'), isRead: false },
    { what: 'its base branch found again', before: generateBranchChanges({ committed: null }), after: withCommits('a'), isRead: false },
  ])('is read again when the branch gets $what: $isRead', async ({ before, after, isRead }) => {
    const { changes, readAgain } = await setUpPullRequest();
    changes.value = before;
    await nextTick();
    readAgain.mockClear();

    changes.value = after;
    await nextTick();

    expect(readAgain).toHaveBeenCalledTimes(isRead ? 1 : 0);
  });

  it('is being read until GitHub answers, but not once that failed', async () => {
    const { read, isRead, failure } = await setUpPullRequest();
    const onceRead = read.offer.value;
    isRead.value = false;
    const whileRead = read.offer.value;

    failure.value = FAILED;

    expect({ onceRead, whileRead, onceFailed: read.offer.value }).toEqual({
      onceRead: OPENED,
      whileRead: { kind: 'reading' },
      onceFailed: null,
    });
  });

  it('stays when GitHub cannot be read again', async () => {
    const { read, failure } = await setUpPullRequest();

    failure.value = FAILED;

    expect(read.offer.value).toEqual(OPENED);
  });

  it('is being read until the changes are too, as they tell whether there is something to open, unless they cannot be read', async () => {
    const { read, changes, changesFailure } = await setUpPullRequest({ pullRequests: [] });
    const onceRead = read.offer.value;
    changes.value = undefined;
    const withoutChanges = read.offer.value;

    changesFailure.value = FAILED;

    expect({ onceRead, withoutChanges, onceFailed: read.offer.value }).toEqual({
      onceRead: { kind: 'missing' },
      withoutChanges: { kind: 'reading' },
      onceFailed: null,
    });
  });

  it('is nothing when the repository is not on GitHub, nor to open in a DRI project', async () => {
    const elsewhere = await setUpPullRequest({ pullRequests: [] });
    elsewhere.isOnGithub.value = false;
    const dri = await setUpPullRequest({ type: 'dri', pullRequests: [] });

    expect([elsewhere, dri].map(({ read }) => read.offer.value)).toEqual([null, null]);
  });

  it('opens in the browser', async () => {
    const { read, devaim } = await setUpPullRequest();

    read.open(PULL_REQUEST.url);

    expect(devaim.openExternal.mock.calls).toEqual([[PULL_REQUEST.url]]);
  });
});
