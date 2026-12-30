import { afterEach, describe, expect, it } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import type { BranchChanges } from '#shared/contract';
import { generateBranchChanges, generateBranchCommit } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateCommitOrigin, generateReviewComment } from '#test-support/generators/review-comment.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import type { ReviewComment } from '../domain/review-comments.ts';
import { useChangesChoice } from './use-changes-choice.ts';

const ONE = generateChangedFile({ path: 'one.ts' });
const TWO = generateChangedFile({ path: 'two.ts' });
const FIRST = generateBranchCommit({ authoredAt: '2026-01-05T10:00:00Z', files: [ONE] });
const SECOND = generateBranchCommit({ authoredAt: '2026-01-05T11:00:00Z', files: [TWO, ONE] });
const committed = (...commits: (typeof FIRST)[]) => ({ files: [ONE, TWO], commits, hasOlderCommits: false });
const DRAFTS = generateBranchChanges({ uncommitted: [ONE, TWO] });
const FULL = generateBranchChanges({ uncommitted: [TWO], committed: committed(FIRST, SECOND) });

afterEach(() => {
  localStorage.clear();
});

async function setUpChoice(first?: BranchChanges, projectId = 'project-1') {
  const changes = shallowRef(first);
  const worktreePath = shallowRef('/worktrees/own');
  const comments = shallowRef<readonly ReviewComment[]>([]);
  const choice = await createScreenApp().mountComposable(() => useChangesChoice(projectId, changes, worktreePath, comments));
  const readFile = () => choice.file.value && `${choice.file.value.scope.kind} ${choice.file.value.file.path}`;
  return { changes, worktreePath, comments, choice, readFile };
}

describe('the view', () => {
  it('remembers the file layout of the project when it opens again', async () => {
    const { choice } = await setUpChoice(FULL);

    choice.layout.value = 'flat';

    expect({
      later: (await setUpChoice(FULL)).choice.layout.value,
      otherProject: (await setUpChoice(FULL, 'project-2')).choice.layout.value,
    }).toEqual({ later: 'flat', otherProject: 'tree' });
  });

  it('is not known until the changes are read, then follows the branch while the user chose none', async () => {
    const { changes, choice } = await setUpChoice();
    const views = [choice.view.value];

    for (const next of [DRAFTS, FULL, undefined, DRAFTS]) {
      changes.value = next;
      await nextTick();
      views.push(choice.view.value);
    }

    expect(views).toEqual([null, 'uncommitted', 'branch', 'branch', 'uncommitted']);
  });

  it('is the one the user chose from then on, for that project only', async () => {
    const { changes, choice } = await setUpChoice(FULL);

    choice.view.value = 'commits';
    changes.value = DRAFTS;
    await nextTick();

    expect({
      here: choice.view.value,
      later: (await setUpChoice(FULL)).choice.view.value,
      otherProject: (await setUpChoice(FULL, 'project-2')).choice.view.value,
    }).toEqual({ here: 'commits', later: 'commits', otherProject: 'branch' });
  });

  it('lists its files', async () => {
    const { choice } = await setUpChoice(FULL);
    const listKinds = () => choice.groups.value.map(({ scope }) => scope.kind);
    const inBranch = listKinds();

    choice.view.value = 'uncommitted';

    expect({ inBranch, inUncommitted: listKinds() }).toEqual({ inBranch: ['uncommitted', 'committed'], inUncommitted: ['uncommitted'] });
  });
});

describe('the file', () => {
  it('stays the one chosen when the agent drops its change, as long as the user has a comment on it', async () => {
    const { changes, comments, choice, readFile } = await setUpChoice(DRAFTS);
    choice.chooseFile({ file: ONE, scope: { kind: 'uncommitted' } });
    comments.value = [generateReviewComment()];
    const place = choice.place.value;

    changes.value = generateBranchChanges({ uncommitted: [TWO] });
    await nextTick();
    const withComment = { file: readFile(), hasMoved: choice.place.value !== place };
    comments.value = [];

    expect({ withComment, without: readFile() }).toEqual({
      withComment: { file: 'uncommitted one.ts', hasMoved: false },
      without: undefined,
    });
  });

  it('stays the one chosen when the agent commits it, and in another view that lists it', async () => {
    const { changes, choice, readFile } = await setUpChoice(DRAFTS);
    choice.chooseFile({ file: ONE, scope: { kind: 'uncommitted' } });
    const files = [readFile()];

    changes.value = FULL;
    await nextTick();
    files.push(readFile());
    choice.view.value = 'commits';
    files.push(readFile());
    choice.chooseCommit(SECOND);
    files.push(readFile());
    choice.view.value = 'uncommitted';
    files.push(readFile());
    choice.view.value = 'branch';
    files.push(readFile());

    expect(files).toEqual(['uncommitted one.ts', 'committed one.ts', undefined, 'commit one.ts', undefined, 'committed one.ts']);
  });

  it('is the first one of a commit until the user chooses one, and none elsewhere', async () => {
    const { choice, readFile } = await setUpChoice(FULL);
    const inBranch = readFile();

    choice.view.value = 'commits';
    choice.chooseCommit(SECOND);

    expect({ inBranch, inCommit: readFile() }).toEqual({ inBranch: undefined, inCommit: 'commit two.ts' });
  });
});

describe('the commit', () => {
  it('stays the one chosen when an amend writes it again, and goes when it leaves the branch', async () => {
    const { changes, choice } = await setUpChoice(FULL);
    const amended = generateBranchCommit({ authoredAt: SECOND.authoredAt, files: [ONE] });
    choice.view.value = 'commits';
    choice.chooseCommit(SECOND);

    changes.value = generateBranchChanges({ committed: committed(FIRST, amended) });
    await nextTick();
    const onceAmended = choice.commit.value;
    changes.value = generateBranchChanges({ committed: committed(FIRST) });
    await nextTick();

    expect({ onceAmended, onceGone: choice.commit.value }).toEqual({ onceAmended: amended, onceGone: undefined });
  });
});

describe('the place of the user', () => {
  it('changes when they go to another view, commit, file or branch', async () => {
    const { worktreePath, choice } = await setUpChoice(FULL);
    const places = [choice.place.value];
    const actions = [
      () => (choice.view.value = 'commits'),
      () => {
        choice.chooseCommit(SECOND);
      },
      () => {
        choice.chooseFile({ file: ONE, scope: choice.file.value?.scope ?? { kind: 'committed' } });
      },
      () => (worktreePath.value = '/worktrees/side'),
    ];

    for (const act of actions) {
      act();
      await nextTick();
      places.push(choice.place.value);
    }

    expect(new Set(places).size).toBe(actions.length + 1);
  });

  it('stays when they choose again what shows, and when a read changes it', async () => {
    const { changes, choice } = await setUpChoice(DRAFTS);
    choice.chooseFile({ file: ONE, scope: { kind: 'uncommitted' } });
    const before = choice.place.value;

    if (choice.file.value) choice.chooseFile(choice.file.value);
    changes.value = FULL;
    await nextTick();
    const onceCommitted = choice.place.value;
    choice.view.value = 'commits';
    choice.chooseCommit(FIRST);
    const onCommit = choice.place.value;
    if (choice.commit.value) choice.chooseCommit(choice.commit.value);

    expect({ onceCommitted, onSameCommit: choice.place.value }).toEqual({ onceCommitted: before, onSameCommit: onCommit });
  });

  it('forgets the commit and the file of the branch before', async () => {
    const { worktreePath, choice } = await setUpChoice(FULL);
    choice.view.value = 'commits';
    choice.chooseCommit(FIRST);

    worktreePath.value = '/worktrees/side';
    await nextTick();

    expect({ commit: choice.commit.value, file: choice.file.value }).toEqual({ commit: undefined, file: undefined });
  });
});

describe('a commit that has comments', () => {
  // The user chose SECOND, and one.ts in it, then the agent wrote the commits again.
  async function setUpCommented(comments: readonly ReviewComment[], ...commits: (typeof FIRST)[]) {
    const setUp = await setUpChoice(FULL);
    setUp.choice.view.value = 'commits';
    setUp.choice.chooseCommit(SECOND);
    setUp.choice.chooseFile({ file: ONE, scope: { kind: 'commit', hash: SECOND.hash } });
    setUp.comments.value = comments;
    const before = setUp.choice.fileKey.value;
    setUp.changes.value = generateBranchChanges({ committed: committed(...commits) });
    await nextTick();
    return { ...setUp, isSamePlace: () => setUp.choice.fileKey.value === before };
  }
  const onSecond = generateReviewComment({ origin: generateCommitOrigin(SECOND) });
  const squashed = generateBranchCommit({ authoredAt: FIRST.authoredAt, files: [ONE, TWO] });

  it('stays on screen once a squash took it away, for as long as it has them', async () => {
    const { choice, comments, readFile, isSamePlace } = await setUpCommented([onSecond], squashed);
    const withComment = { commit: choice.commit.value?.hash, file: readFile(), isSamePlace: isSamePlace() };

    comments.value = [];

    expect({ withComment, without: choice.commit.value }).toEqual({
      withComment: { commit: SECOND.hash, file: 'commit one.ts', isSamePlace: true },
      without: undefined,
    });
  });

  it('stays on screen while the user edits there a comment written elsewhere', async () => {
    const editedAt = { path: 'one.ts', isUntracked: false, origin: generateCommitOrigin(SECOND) };
    const { choice, comments } = await setUpCommented([generateReviewComment({ draft: 'Words', editedAt })], squashed);
    const whileEdited = choice.commit.value?.hash;

    comments.value = [generateReviewComment()];

    expect({ whileEdited, onceSaved: choice.commit.value }).toEqual({ whileEdited: SECOND.hash, onceSaved: undefined });
  });

  it('leaves the screen when the comments are on another one', async () => {
    const { choice } = await setUpCommented([generateReviewComment({ origin: generateCommitOrigin(FIRST) })], squashed);

    expect(choice.commit.value).toBeUndefined();
  });

  it('is followed through an amend, then stays once a squash takes it away', async () => {
    const amended = generateBranchCommit({ authoredAt: SECOND.authoredAt, files: [TWO] });
    const onAmended = generateReviewComment({ origin: generateCommitOrigin(amended) });
    const { choice, changes, readFile, isSamePlace } = await setUpCommented([onAmended], FIRST, amended);
    // The amend dropped the file, which stays for its comment.
    const onceAmended = { commit: choice.commit.value?.hash, file: readFile(), isSamePlace: isSamePlace() };

    changes.value = generateBranchChanges({ committed: committed(squashed) });
    await nextTick();

    const kept = { commit: amended.hash, file: 'commit one.ts', isSamePlace: true };
    expect({ onceAmended, onceSquashed: { commit: choice.commit.value?.hash, file: readFile(), isSamePlace: isSamePlace() } }).toEqual({
      onceAmended: kept,
      onceSquashed: kept,
    });
  });
});

describe('a commit written in the same second as another one', () => {
  it('is found again once a rebase that had not reached it yet ends', async () => {
    const { authoredAt } = FIRST;
    const [one, two] = [generateBranchCommit({ authoredAt, files: [ONE] }), generateBranchCommit({ authoredAt, files: [TWO] })];
    const again = generateBranchCommit({ authoredAt, subject: two.subject, files: [TWO] });
    const { changes, choice } = await setUpChoice(generateBranchChanges({ committed: committed(one, two) }));
    choice.chooseCommit(two);

    changes.value = generateBranchChanges({ committed: committed(one) });
    await nextTick();
    changes.value = generateBranchChanges({ committed: committed(one, again) });
    await nextTick();

    expect(choice.commit.value).toBe(again);
  });
});

describe('the key of the file', () => {
  it('stays when the agent renames the file, and once that is committed', async () => {
    const { changes, comments, choice, readFile } = await setUpChoice(DRAFTS);
    choice.chooseFile({ file: ONE, scope: { kind: 'uncommitted' } });
    comments.value = [generateReviewComment()];
    const read = () => [readFile(), choice.fileKey.value];
    const [, before] = read();
    const renamed = generateChangedFile({ path: 'three.ts', status: 'R', previousPath: 'one.ts' });

    changes.value = generateBranchChanges({ uncommitted: [renamed] });
    const onceRenamed = read();
    changes.value = generateBranchChanges({ committed: { ...committed(FIRST), files: [{ ...renamed, previousPath: undefined }] } });

    expect({ onceRenamed, onceCommitted: read() }).toEqual({
      onceRenamed: ['uncommitted three.ts', before],
      onceCommitted: ['uncommitted one.ts', before],
    });
  });

  it('is another one for the first file that a commit shows, for each place, and none without a file', async () => {
    const { choice } = await setUpChoice(FULL);
    const none = choice.fileKey.value;
    choice.view.value = 'commits';
    choice.chooseCommit(SECOND);
    const first = choice.fileKey.value;
    choice.chooseCommit(FIRST);
    const other = choice.fileKey.value;
    choice.chooseFile({ file: ONE, scope: { kind: 'commit', hash: FIRST.hash } });

    expect({ none, count: new Set([first, other, choice.fileKey.value]).size }).toEqual({ none: null, count: 3 });
  });
});
