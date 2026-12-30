import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { BranchChanges, ChangedFile, ChangesPlace, DiffOfFile, DiffScope, Project } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateBranchChanges, generateBranchCommit, generateProjectBranch } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateDiffOfFile } from '#test-support/generators/diff-of-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { type ChangesOfProject, useChanges } from './use-changes.ts';
import { useProjectBranches } from './use-project-branches.ts';

const OWN = '/worktrees/own';
const SIDE = '/worktrees/side';
const PROJECT = generateProject({
  branch: 'dev-1',
  worktreePath: OWN,
  branches: [{ branch: 'dev-1-side', worktreePath: SIDE, repositoryId: 'default', isAgentActive: false }],
});
const ONE = generateChangedFile({ path: 'one.ts' });
const TWO = generateChangedFile({ path: 'two.ts' });
const UNCOMMITTED: DiffScope = { kind: 'uncommitted' };
const COMMIT = generateBranchCommit({ files: [ONE, TWO] });
const NOTHING_FAILED = { error: null, count: 0 };

// Vue Query answers through timers, and tells its reads apart by their time: the clock is the one of the test.
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
});

const readFiles = ({ changes }: ChangesOfProject) => changes.value?.uncommitted;

function chooseFile({ choice }: ChangesOfProject, file: ChangedFile): void {
  choice.chooseFile({ file, scope: UNCOMMITTED });
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(1);
  await nextTick();
}

async function wait(seconds: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  await nextTick();
}

// The changes of PROJECT, shown. Each read waits until the test answers it.
async function setUpChanges({ isShownFirst = true, project = PROJECT }: { isShownFirst?: boolean; project?: Project } = {}) {
  const reads = answerWhenTold<[string, ChangesPlace?], BranchChanges>();
  const diffs = answerWhenTold<[string, ChangedFile, DiffScope, ChangesPlace?], DiffOfFile>();
  const devaim = createFakeDevaim({
    fetchBranches: () => Promise.resolve([generateProjectBranch({ worktreePath: OWN }), generateProjectBranch({ worktreePath: SIDE })]),
    fetchPullRequests: () => Promise.resolve([]),
    fetchChanges: reads.call,
    fetchDiff: diffs.call,
  });
  const app = createScreenApp({ devaim });
  const { queryClient } = app.data;
  const projectsKey = projectsQuery(devaim).queryKey;
  queryClient.setQueryData(projectsKey, [project]);
  const isShown = shallowRef(isShownFirst);
  const changes = await app.mountComposable(() => {
    const branches = useProjectBranches(project.id, () => isShown.value);
    return { ...useChanges(project.id, branches, () => isShown.value), chosenKey: branches.chosenKey };
  });
  await settle();
  const answerChanges = async (index: number, answer: BranchChanges) => {
    reads.answers[index]?.resolve(answer);
    await settle();
  };
  const answerFiles = async (index: number, files: ChangedFile[] | Error) => {
    if (files instanceof Error) reads.answers[index]?.reject(files);
    else await answerChanges(index, generateBranchChanges({ uncommitted: files }));
    await settle();
  };
  const answerDiff = async (index: number, hunks: string | Error) => {
    if (hunks instanceof Error) diffs.answers[index]?.reject(hunks);
    else diffs.answers[index]?.resolve(generateDiffOfFile(hunks));
    await settle();
  };
  const writeProjects = async (projects: Project[]) => {
    queryClient.setQueryData(projectsKey, projects);
    await settle();
  };
  return { app, devaim, changes, isShown, reads, diffs, answerChanges, answerFiles, answerDiff, writeProjects };
}

// The same, with ONE and TWO read, and the diff of ONE shown.
async function setUpDiff() {
  const setUp = await setUpChanges();
  await setUp.answerFiles(0, [ONE, TWO]);
  chooseFile(setUp.changes, ONE);
  await settle();
  await setUp.answerDiff(0, '+first');
  return setUp;
}

describe('the files that changed', () => {
  it('are read as the tab shows, then 5 seconds after each read, and never while it is hidden', async () => {
    const { changes, isShown, reads, answerFiles } = await setUpChanges({ isShownFirst: false });
    const count = () => reads.answers.length;
    await wait(20);
    const whileHidden = count();

    isShown.value = true;
    await settle();
    const onShow = count();
    await answerFiles(0, [ONE]);
    await wait(4.9);
    const before5Seconds = count();
    await wait(0.2);
    const after5Seconds = count();
    await answerFiles(1, [ONE, TWO]);
    isShown.value = false;
    await wait(20);
    const onceHidden = count();
    isShown.value = true;
    await settle();

    expect({ whileHidden, onShow, before5Seconds, after5Seconds, onceHidden, onNextShow: count(), files: readFiles(changes) }).toEqual({
      whileHidden: 0,
      onShow: 1,
      before5Seconds: 1,
      after5Seconds: 2,
      onceHidden: 2,
      onNextShow: 3,
      files: [ONE, TWO],
    });
  });

  it('are read while the window is in the background, as the agent goes on there', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const { reads, answerFiles } = await setUpChanges();
    await answerFiles(0, [ONE]);

    await wait(5.1);

    expect(reads.answers.length).toBe(2);
    visibility.mockRestore();
  });

  it('show however slow git is: the next read waits for the one that runs', async () => {
    const { changes, reads, answerFiles } = await setUpChanges();

    await wait(12);
    const whileFirst = { reads: reads.answers.length, files: readFiles(changes) };
    await answerFiles(0, [ONE]);
    const onceRead = readFiles(changes);
    await wait(17.5);
    const whileSecond = reads.answers.length;
    await answerFiles(1, [TWO]);

    expect({ whileFirst, onceRead, whileSecond, files: readFiles(changes) }).toEqual({
      whileFirst: { reads: 1, files: undefined },
      onceRead: [ONE],
      whileSecond: 2,
      files: [TWO],
    });
  });

  it('are read afresh on Refresh, even while an older read runs', async () => {
    const { changes, reads, answerFiles } = await setUpChanges();
    await answerFiles(0, [ONE]);
    await wait(5.1);

    void changes.refresh();
    await settle();
    await answerFiles(1, [ONE]);
    const isWaitingOnceOld = changes.isWaiting.value;
    await answerFiles(2, [TWO]);

    expect({ reads: reads.answers.length, isWaitingOnceOld, isWaiting: changes.isWaiting.value, files: readFiles(changes) }).toEqual({
      reads: 3,
      isWaitingOnceOld: true,
      isWaiting: false,
      files: [TWO],
    });
  });

  it('tell that the user waits for the first read, for Refresh and for another branch, not for the reads between', async () => {
    const { changes, answerFiles } = await setUpChanges();
    const first = changes.isWaiting.value;
    await answerFiles(0, [ONE]);
    const onceRead = changes.isWaiting.value;
    await wait(5.1);
    const between = changes.isWaiting.value;
    await answerFiles(1, [ONE]);
    void changes.refresh();
    await settle();
    const onRefresh = changes.isWaiting.value;
    await answerFiles(2, new Error('fatal'));
    const onceRefreshFailed = changes.isWaiting.value;
    changes.chosenKey.value = SIDE;
    await settle();

    expect({ first, onceRead, between, onRefresh, onceRefreshFailed, onOtherBranch: changes.isWaiting.value }).toEqual({
      first: true,
      onceRead: false,
      between: false,
      onRefresh: true,
      onceRefreshFailed: false,
      onOtherBranch: true,
    });
  });

  it('do not tell that the user waits while a first read that failed is tried again', async () => {
    const { changes, answerFiles } = await setUpChanges();
    await answerFiles(0, new Error('fatal'));

    await wait(5.1);

    expect(changes.isWaiting.value).toBe(false);
  });

  it('tell that the user waits for Refresh on the branch it reads only', async () => {
    const { changes, answerFiles } = await setUpChanges();
    await answerFiles(0, [ONE]);
    void changes.refresh();
    await settle();

    changes.chosenKey.value = SIDE;
    await settle();
    await answerFiles(2, [TWO]);
    const onOtherBranch = changes.isWaiting.value;
    void changes.refresh();
    await settle();
    await answerFiles(1, [ONE]);
    const onceFirstRefreshed = changes.isWaiting.value;
    await answerFiles(3, [TWO]);

    expect({ onOtherBranch, onceFirstRefreshed, onceRefreshed: changes.isWaiting.value }).toEqual({
      onOtherBranch: false,
      onceFirstRefreshed: true,
      onceRefreshed: false,
    });
  });

  it('are not read once the project is deleted', async () => {
    const { reads, answerFiles, writeProjects } = await setUpChanges();
    await answerFiles(0, [ONE]);

    await writeProjects([]);
    await wait(20);

    expect(reads.answers.length).toBe(1);
  });

  it('are forgotten with the tab, and so is the diff', async () => {
    const { app } = await setUpDiff();

    app.app.unmount();
    await settle();

    const queryCache = app.data.queryClient.getQueryCache();
    expect(['changes', 'diff'].flatMap((kind) => queryCache.findAll({ queryKey: ['git', kind] }))).toEqual([]);
  });
});

describe('the branches', () => {
  it('show their own files, read afresh each time, and nothing of the branch before meanwhile', async () => {
    const { changes, reads, answerFiles } = await setUpChanges();
    await answerFiles(0, [ONE]);
    chooseFile(changes, ONE);

    changes.chosenKey.value = SIDE;
    await settle();
    const whileSide = { files: readFiles(changes), chosen: changes.choice.file.value?.file };
    await answerFiles(1, [ONE, TWO]);
    const side = { files: readFiles(changes), chosen: changes.choice.file.value?.file };
    changes.chosenKey.value = OWN;
    await settle();
    const whileOwn = readFiles(changes);

    expect({ whileSide, side, whileOwn, calls: reads.call.mock.calls }).toEqual({
      whileSide: { files: undefined, chosen: undefined },
      side: { files: [ONE, TWO], chosen: undefined },
      whileOwn: undefined,
      calls: [
        [PROJECT.id, { worktreePath: OWN }],
        [PROJECT.id, { worktreePath: SIDE }],
        [PROJECT.id, { worktreePath: OWN }],
      ],
    });
  });

  it('ignore the files of the branch before when they come late', async () => {
    const { changes, answerFiles } = await setUpChanges();

    changes.chosenKey.value = SIDE;
    await settle();
    await answerFiles(1, [TWO]);
    await answerFiles(0, [ONE]);

    expect(readFiles(changes)).toEqual([TWO]);
  });

  it('keep the files, the diff and the branch shown when something else changes in the project', async () => {
    const { changes, reads, answerFiles, answerDiff, writeProjects } = await setUpChanges();
    changes.chosenKey.value = SIDE;
    await settle();
    await answerFiles(1, [ONE]);
    chooseFile(changes, ONE);
    await settle();
    await answerDiff(0, '+first');

    await writeProjects([{ ...PROJECT, isAutoMode: true }]);

    expect({
      shown: changes.chosenKey.value,
      files: readFiles(changes),
      diff: changes.diff.value?.hunks,
      chosen: changes.choice.file.value?.file,
      reads: reads.answers.length,
    }).toEqual({ shown: SIDE, files: [ONE], diff: '+first', chosen: ONE, reads: 2 });
  });
});

describe('what the commits are compared with', () => {
  const ON_BASE: ChangesPlace = { worktreePath: OWN };
  const ON_BRANCH: ChangesPlace = { worktreePath: OWN, stackedOn: { name: 'dev-0' } };
  const OUTSIDE: ChangesPlace = { outside: { repositoryId: 'default', headHash: 'a' } };
  const COMMITTED: DiffScope = { kind: 'committed' };
  const withCommitted = (...files: ChangedFile[]) =>
    generateBranchChanges({ committed: { files, commits: [COMMIT], hasOlderCommits: false } });

  // The changes of the branch at a place that the test moves.
  async function setUpPlace(first: ChangesPlace | null) {
    const reads = answerWhenTold<[string, ChangesPlace?], BranchChanges>();
    const diffs = answerWhenTold<[string, ChangedFile, DiffScope, ChangesPlace?], DiffOfFile>();
    const place = shallowRef(first);
    const chosenKey = shallowRef(OWN);
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchChanges: reads.call, fetchDiff: diffs.call }) });
    const changes = await app.mountComposable(() =>
      useChanges(PROJECT.id, { chosen: shallowRef(), chosenKey, entries: shallowRef([]), place }, () => true),
    );
    await settle();
    return { changes, reads, diffs, place, chosenKey };
  }

  it('is waited for: nothing is read before', async () => {
    const { reads, place } = await setUpPlace(null);
    const before = reads.answers.length;

    place.value = ON_BRANCH;
    await settle();

    expect({ before, calls: reads.call.mock.calls }).toEqual({ before: 0, calls: [[PROJECT.id, ON_BRANCH]] });
  });

  it('can become another branch: the files and the diff stay until they are read again, so that an editor stays open', async () => {
    const { changes, reads, diffs, place } = await setUpPlace(ON_BRANCH);
    reads.answers[0]?.resolve({ ...withCommitted(ONE), baseBranch: 'dev-0' });
    await settle();
    changes.choice.chooseFile({ file: ONE, scope: COMMITTED });
    await settle();
    diffs.answers[0]?.resolve(generateDiffOfFile('+first'));
    await settle();
    const readState = () => ({
      files: changes.changes.value?.committed?.files,
      file: changes.choice.file.value?.file,
      diff: changes.diff.value?.hunks,
      place: changes.choice.place.value,
    });
    const before = readState();

    place.value = ON_BASE;
    await settle();
    const meanwhile = readState();
    reads.answers[1]?.resolve(withCommitted(ONE, TWO));
    await settle();
    diffs.answers.at(-1)?.resolve(generateDiffOfFile('+second'));
    await settle();

    expect({ meanwhile, after: readState(), firstDiff: diffs.call.mock.calls[0], lastDiff: diffs.call.mock.lastCall }).toEqual({
      meanwhile: before,
      after: { ...before, files: [ONE, TWO], diff: '+second' },
      firstDiff: [PROJECT.id, ONE, COMMITTED, ON_BRANCH],
      lastDiff: [PROJECT.id, ONE, COMMITTED, { ...ON_BASE, stackedOn: { name: 'dev' } }],
    });
  });

  it('can become another branch while git fails: the files stay, with the reason, until a read works', async () => {
    const { changes, reads, place } = await setUpPlace(ON_BRANCH);
    reads.answers[0]?.resolve(withCommitted(ONE));
    await settle();
    const reason = new Error('fatal');

    place.value = ON_BASE;
    await settle();
    const isWaiting = changes.isWaiting.value;
    reads.answers[1]?.reject(reason);
    await settle();
    const readState = () => ({ files: changes.changes.value?.committed?.files, error: changes.changesFailure.value.error });
    const onceFailed = readState();
    await wait(5.1);
    reads.answers[2]?.resolve(withCommitted(ONE, TWO));
    await settle();

    expect({ isWaiting, onceFailed, after: readState() }).toEqual({
      isWaiting: false,
      onceFailed: { files: [ONE], error: reason },
      after: { files: [ONE, TWO], error: null },
    });
  });

  it('has no files of the branch before once the user goes to another one', async () => {
    const { changes, reads, place, chosenKey } = await setUpPlace(ON_BRANCH);
    reads.answers[0]?.resolve(withCommitted(ONE));
    await settle();

    chosenKey.value = SIDE;
    place.value = { worktreePath: SIDE };
    await settle();

    expect(changes.changes.value).toBeUndefined();
  });

  it('is read once for a pull request outside the project, until GitHub has another commit of it', async () => {
    const { reads, place } = await setUpPlace(OUTSIDE);
    reads.answers[0]?.resolve(withCommitted(ONE));
    await settle();
    await wait(70);
    const later = reads.answers.length;

    place.value = { outside: { repositoryId: 'default', headHash: 'b' } };
    await settle();

    expect({ later, onceChanged: reads.answers.length }).toEqual({ later: 1, onceChanged: 2 });
  });

  it('is read again a minute later for one that could not be read', async () => {
    const { changes, reads } = await setUpPlace(OUTSIDE);
    reads.answers[0]?.reject(new Error('offline'));
    await settle();
    await wait(50);
    const before = reads.answers.length;

    await wait(11);

    expect({ before, after: reads.answers.length, error: changes.changesFailure.value.error }).toEqual({
      before: 1,
      after: 2,
      error: new Error('offline'),
    });
  });
});

describe('the diff of the file chosen', () => {
  it('is read once chosen, then after each read of the files that works, and stays meanwhile', async () => {
    const { changes, diffs, answerFiles, answerDiff } = await setUpDiff();
    const once = { diff: changes.diff.value?.hunks, reads: diffs.answers.length };

    await wait(5.1);
    const whileFilesRead = diffs.answers.length;
    await answerFiles(1, [ONE, TWO]);
    const whileRead = { diff: changes.diff.value?.hunks, reads: diffs.answers.length };
    await answerDiff(1, '+second');

    expect({ once, whileFilesRead, whileRead, diff: changes.diff.value?.hunks, calls: diffs.call.mock.calls }).toEqual({
      once: { diff: '+first', reads: 1 },
      whileFilesRead: 1,
      whileRead: { diff: '+first', reads: 2 },
      diff: '+second',
      calls: [
        [PROJECT.id, ONE, UNCOMMITTED, { worktreePath: OWN }],
        [PROJECT.id, ONE, UNCOMMITTED, { worktreePath: OWN }],
      ],
    });
  });

  it('is read after the files when the tab shows again, and not once it is hidden', async () => {
    const { isShown, diffs, answerFiles } = await setUpDiff();
    await wait(5.1);

    isShown.value = false;
    await settle();
    await answerFiles(1, [ONE]);
    const onceHidden = diffs.answers.length;
    isShown.value = true;
    await settle();
    const whileFilesRead = diffs.answers.length;
    await answerFiles(2, [ONE]);

    expect({ onceHidden, whileFilesRead, onceFilesRead: diffs.answers.length }).toEqual({
      onceHidden: 1,
      whileFilesRead: 1,
      onceFilesRead: 2,
    });
  });

  it('shows however slow git is: the next read waits for the one that runs', async () => {
    const { changes, diffs, answerFiles, answerDiff } = await setUpDiff();
    for (const index of [1, 2, 3]) {
      await wait(5.1);
      await answerFiles(index, [ONE]);
    }
    const reads = diffs.answers.length;

    await answerDiff(1, '+second');

    expect({ reads, diff: changes.diff.value?.hunks }).toEqual({ reads: 2, diff: '+second' });
  });

  it('is read afresh once Refresh has read the files, even while an older read runs', async () => {
    const { changes, diffs, answerFiles, answerDiff } = await setUpDiff();
    await wait(5.1);
    await answerFiles(1, [ONE]);

    void changes.refresh();
    await settle();
    await answerFiles(2, [ONE]);
    await answerDiff(1, '+older');
    const onceOld = changes.diff.value?.hunks;
    await answerDiff(2, '+newer');

    expect({ onceOld, diff: changes.diff.value?.hunks, reads: diffs.answers.length }).toEqual({
      onceOld: '+first',
      diff: '+newer',
      reads: 3,
    });
  });

  it('waits for the read that runs again once Refresh is over', async () => {
    const { changes, diffs, answerFiles, answerDiff } = await setUpDiff();
    void changes.refresh();
    await settle();
    await answerFiles(1, [ONE]);

    await wait(5.1);
    await answerFiles(2, [ONE]);
    await answerDiff(1, '+second');

    expect({ reads: diffs.answers.length, diff: changes.diff.value?.hunks }).toEqual({ reads: 2, diff: '+second' });
  });

  it('stays when the file is chosen again', async () => {
    const { changes, diffs } = await setUpDiff();

    changes.choice.chooseFile(changes.choice.file.value ?? { file: TWO, scope: UNCOMMITTED });
    await settle();

    expect({ diff: changes.diff.value?.hunks, reads: diffs.answers.length }).toEqual({ diff: '+first', reads: 1 });
  });

  it('shows nothing of the file before while it is read, nor when that one comes late', async () => {
    const { changes, answerDiff } = await setUpDiff();

    chooseFile(changes, TWO);
    await settle();
    const whileRead = changes.diff.value?.hunks;
    chooseFile(changes, ONE);
    await settle();
    const onceBack = changes.diff.value?.hunks;
    await answerDiff(1, '+of two');

    expect({ whileRead, onceBack, onceLate: changes.diff.value?.hunks, chosen: changes.choice.file.value?.file }).toEqual({
      whileRead: undefined,
      onceBack: undefined,
      onceLate: undefined,
      chosen: ONE,
    });
  });

  it('is read as that of the whole branch once the agent commits the file, and stays meanwhile, even in a view just opened', async () => {
    const { changes, diffs, answerChanges, answerDiff } = await setUpDiff();
    changes.choice.view.value = 'branch';
    await settle();
    const inOtherView = changes.diff.value?.hunks;
    await wait(5.1);

    await answerChanges(1, generateBranchChanges({ committed: { files: [ONE], commits: [COMMIT], hasOlderCommits: false } }));
    const whileRead = changes.diff.value?.hunks;
    await answerDiff(1, '+committed');

    expect({
      inOtherView,
      whileRead,
      diff: changes.diff.value?.hunks,
      scopes: diffs.call.mock.calls.map(([, , scope]) => scope.kind),
    }).toEqual({
      inOtherView: '+first',
      whileRead: '+first',
      diff: '+committed',
      scopes: ['uncommitted', 'committed'],
    });
  });

  it('is read once for a commit, which never changes, and again only when it could not be', async () => {
    const { changes, diffs, answerChanges, answerDiff } = await setUpChanges();
    const answer = generateBranchChanges({ committed: { files: [ONE], commits: [COMMIT], hasOlderCommits: false } });
    await answerChanges(0, answer);
    changes.choice.view.value = 'commits';
    changes.choice.chooseCommit(COMMIT);
    await settle();
    await answerDiff(0, new Error('fatal'));
    await wait(5.1);
    await answerChanges(1, answer);
    await answerDiff(1, '+of the commit');
    const onceRead = { reads: diffs.answers.length, diff: changes.diff.value?.hunks, failure: changes.diffFailure.value.error };

    await wait(5.1);
    await answerChanges(2, answer);

    expect({ onceRead, reads: diffs.answers.length, call: diffs.call.mock.lastCall }).toEqual({
      onceRead: { reads: 2, diff: '+of the commit', failure: null },
      reads: 2,
      call: [PROJECT.id, ONE, { kind: 'commit', hash: COMMIT.hash }, { worktreePath: OWN }],
    });
  });

  it('is never that of the file before when an amend takes the file out of the commit, even when it cannot be read', async () => {
    const { changes, answerChanges, answerDiff } = await setUpChanges();
    const answerCommit = (index: number, ...files: ChangedFile[]) =>
      answerChanges(index, generateBranchChanges({ committed: { files, commits: [{ ...COMMIT, files }], hasOlderCommits: false } }));
    await answerCommit(0, ONE, TWO);
    changes.choice.view.value = 'commits';
    changes.choice.chooseCommit(changes.changes.value?.committed?.commits[0] ?? COMMIT);
    await settle();
    await answerDiff(0, '+of one');
    await wait(5.1);

    await answerCommit(1, TWO);
    const whileRead = { path: changes.choice.file.value?.file.path, diff: changes.diff.value?.hunks };
    await answerDiff(1, new Error('fatal'));

    expect({ whileRead, onceFailed: changes.diff.value?.hunks }).toEqual({
      whileRead: { path: 'two.ts', diff: undefined },
      onceFailed: undefined,
    });
  });

  it('goes with the file once it is not changed any more, with no read, and comes back with it', async () => {
    const { changes, diffs, answerFiles } = await setUpDiff();
    await wait(5.1);

    await answerFiles(1, [TWO]);
    const onceGone = { diff: changes.diff.value?.hunks, chosen: changes.choice.file.value?.file, reads: diffs.answers.length };
    await wait(5.1);
    await answerFiles(2, [ONE, TWO]);

    expect({ onceGone, chosen: changes.choice.file.value?.file, reads: diffs.answers.length }).toEqual({
      onceGone: { diff: undefined, chosen: undefined, reads: 1 },
      chosen: ONE,
      reads: 2,
    });
  });

  it('is the one of the file as the last read lists it, and stays meanwhile, such as once the file is staged', async () => {
    const created = generateChangedFile({ path: 'one.ts', status: 'U', isUntracked: true });
    const { changes, diffs, answerFiles, answerDiff } = await setUpChanges();
    await answerFiles(0, [created]);
    chooseFile(changes, created);
    await settle();
    await answerDiff(0, '+as new');
    const added = { ...created, status: 'A', isUntracked: false };
    await wait(5.1);

    await answerFiles(1, [added]);

    const whileRead = changes.diff.value?.hunks;
    await answerDiff(1, new Error('fatal'));
    const onceFailed = { diff: changes.diff.value?.hunks, failures: changes.diffFailure.value.count };
    await wait(5.1);
    await answerFiles(2, [added]);
    await answerDiff(2, '+as added');

    expect({ files: diffs.call.mock.calls.map(([, file]) => file), whileRead, onceFailed, diff: changes.diff.value?.hunks }).toEqual({
      files: [created, added, added],
      whileRead: '+as new',
      onceFailed: { diff: '+as new', failures: 1 },
      diff: '+as added',
    });
  });
});

describe('why a read fails', () => {
  const failure = new Error('fatal: not a git repository');
  const sameFailure = new Error('fatal: not a git repository');
  const otherFailure = new Error('fatal: bad object HEAD');

  it('shows with the files and the diff last read, once for the same reason, until a read works', async () => {
    const { changes, diffs, answerFiles } = await setUpDiff();
    const read = () => ({ files: readFiles(changes), diff: changes.diff.value?.hunks, ...changes.changesFailure.value });
    await wait(5.1);

    await answerFiles(1, failure);
    const onceFailed = read();
    await wait(5.1);
    await answerFiles(2, sameFailure);
    const onceFailedAgain = read();
    await wait(5.1);
    await answerFiles(3, otherFailure);
    const onceFailedOtherwise = read();
    await wait(5.1);
    const diffReads = diffs.answers.length;
    await answerFiles(4, [ONE]);

    const kept = { files: [ONE, TWO], diff: '+first' };
    expect({ onceFailed, onceFailedAgain, onceFailedOtherwise, diffReads, onceWorks: read() }).toEqual({
      onceFailed: { ...kept, error: failure, count: 1 },
      onceFailedAgain: { ...kept, error: failure, count: 1 },
      onceFailedOtherwise: { ...kept, error: otherFailure, count: 2 },
      diffReads: 1,
      onceWorks: { files: [ONE], diff: '+first', error: null, count: 2 },
    });
  });

  it('is said again when Refresh fails for the same reason, and only then', async () => {
    const { changes, answerFiles } = await setUpChanges();
    await answerFiles(0, failure);
    const counts = [changes.changesFailure.value.count];

    for (const index of [1, 2]) {
      if (index === 1) void changes.refresh();
      else await wait(5.1);
      await settle();
      await answerFiles(index, sameFailure);
      counts.push(changes.changesFailure.value.count);
    }

    expect(counts).toEqual([1, 2, 2]);
  });

  it('stays while a first read that failed is tried again', async () => {
    const { changes, answerFiles } = await setUpChanges();
    await answerFiles(0, failure);

    await wait(5.1);
    const whileTried = changes.changesFailure.value;
    await answerFiles(1, [ONE]);

    expect({ whileTried, onceWorks: changes.changesFailure.value }).toEqual({
      whileTried: { error: failure, count: 1 },
      onceWorks: { error: null, count: 1 },
    });
  });

  it('is said again for the diff too when Refresh fails for the same reason', async () => {
    const { changes, answerFiles, answerDiff } = await setUpDiff();
    await wait(5.1);
    await answerFiles(1, [ONE]);
    await answerDiff(1, failure);

    void changes.refresh();
    await settle();
    await answerFiles(2, [ONE]);
    await answerDiff(2, sameFailure);

    expect(changes.diffFailure.value.count).toBe(2);
  });

  it('has a diff read again after the files only, even when the tab shows again', async () => {
    const { isShown, diffs, answerFiles, answerDiff } = await setUpDiff();
    await wait(5.1);
    await answerFiles(1, [ONE]);
    await answerDiff(1, failure);
    isShown.value = false;
    await settle();

    isShown.value = true;
    await settle();

    expect(diffs.answers.length).toBe(2);
  });

  it('stays while the diff of the file is read again once staged', async () => {
    const { changes, answerFiles, answerDiff } = await setUpDiff();
    await wait(5.1);
    await answerFiles(1, [ONE]);
    await answerDiff(1, failure);
    await wait(5.1);

    await answerFiles(2, [{ ...ONE, status: 'A' }]);
    const whileRead = changes.diffFailure.value.error;
    await answerDiff(2, '+staged');

    expect({ whileRead, onceWorks: changes.diffFailure.value.error }).toEqual({ whileRead: failure, onceWorks: null });
  });

  it('stays in another view that shows the same diff, which is not read at once', async () => {
    const { changes, answerFiles, answerDiff } = await setUpChanges();
    await answerFiles(0, [ONE]);
    chooseFile(changes, ONE);
    await settle();
    await answerDiff(0, failure);

    changes.choice.view.value = 'branch';
    await settle();

    expect(changes.diffFailure.value.error).toBe(failure);
  });

  it('goes when the other file of the same path is chosen', async () => {
    const deleted = generateChangedFile({ path: 'one.ts', status: 'D' });
    const created = generateChangedFile({ path: 'one.ts', status: 'U', isUntracked: true });
    const { changes, answerFiles, answerDiff } = await setUpChanges();
    await answerFiles(0, [deleted, created]);
    chooseFile(changes, deleted);
    await settle();
    await answerDiff(0, failure);

    chooseFile(changes, created);
    await settle();

    expect(changes.diffFailure.value.error).toBeNull();
  });

  it('goes with the branch that could not be read', async () => {
    const { changes, answerFiles } = await setUpChanges();
    await answerFiles(0, failure);

    changes.chosenKey.value = SIDE;
    await settle();

    expect(changes.changesFailure.value).toEqual({ error: null, count: 1 });
  });

  it('shows for a diff too, with the one last read, until another file is chosen', async () => {
    const { changes, answerFiles, answerDiff } = await setUpDiff();
    await wait(5.1);
    await answerFiles(1, [ONE, TWO]);

    await answerDiff(1, failure);
    const onceFailed = { diff: changes.diff.value?.hunks, ...changes.diffFailure.value };
    await wait(5.1);
    await answerFiles(2, [ONE, TWO]);
    await answerDiff(2, sameFailure);
    const onceFailedAgain = { diff: changes.diff.value?.hunks, ...changes.diffFailure.value };
    chooseFile(changes, TWO);
    await settle();

    expect({ onceFailed, onceFailedAgain, onceChosen: changes.diffFailure.value, files: changes.changesFailure.value }).toEqual({
      onceFailed: { diff: '+first', error: failure, count: 1 },
      onceFailedAgain: { diff: '+first', error: failure, count: 1 },
      onceChosen: { error: null, count: 1 },
      files: NOTHING_FAILED,
    });
  });
});
