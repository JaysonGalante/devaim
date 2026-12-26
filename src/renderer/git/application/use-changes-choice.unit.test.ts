import { afterEach, describe, expect, it } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import type { BranchChanges } from '#shared/contract';
import { generateBranchChanges, generateBranchCommit } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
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
  const choice = await createScreenApp().mountComposable(() => useChangesChoice(projectId, changes, worktreePath));
  const readFile = () => choice.file.value && `${choice.file.value.scope.kind} ${choice.file.value.file.path}`;
  return { changes, worktreePath, choice, readFile };
}

describe('the view', () => {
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
