import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { BranchChanges, ChangesPlace } from '#shared/contract';
import { readDiffPath } from '#test-support/diff-path.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateBranchChanges, generateBranchCommit, generateProjectBranch } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateDiffOfFile } from '#test-support/generators/diff-of-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { ChangesView } from '../index.ts';

const OWN = '/worktrees/own';
const SIDE = '/worktrees/side';
const PROJECT = generateProject({
  branch: 'dev-1',
  worktreePath: OWN,
  branches: [{ branch: 'dev-1-side', worktreePath: SIDE, repositoryId: 'default', isAgentActive: false }],
});
const [ONE, TWO, SIDE_FILE] = ['one.ts', 'two.ts', 'side.ts'].map((path) => generateChangedFile({ path })) as [
  ReturnType<typeof generateChangedFile>,
  ReturnType<typeof generateChangedFile>,
  ReturnType<typeof generateChangedFile>,
];
const COMMIT = generateBranchCommit({ files: [ONE] });
// one.ts is in a commit, and changed again since.
const CHANGES = generateBranchChanges({ uncommitted: [TWO, ONE], committed: { files: [ONE], commits: [COMMIT], hasOlderCommits: false } });

afterEach(() => {
  localStorage.clear();
});

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}

// Mounts the tab, shown. Its main process answers the changes of the worktree that readChanges() gives.
async function drawChanges(readChanges: (worktreePath: string) => BranchChanges = () => CHANGES) {
  const devaim = createFakeDevaim({
    fetchChanges: (_projectId: string, place?: ChangesPlace) => Promise.resolve(readChanges(place?.worktreePath ?? OWN)),
    fetchDiff: () => Promise.resolve(generateDiffOfFile('@@ -1 +1 @@\n-old\n+new\n')),
    fetchBranches: () =>
      Promise.resolve([
        generateProjectBranch({ worktreePath: OWN, name: 'dev-1' }),
        generateProjectBranch({ worktreePath: SIDE, name: 'dev-1-side' }),
      ]),
    fetchPullRequests: () => Promise.resolve([]),
  });
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  const props = { projectId: PROJECT.id, isShown: true };
  const { host, mounted } = await app.mountScreen(ChangesView, props);
  await settle();
  return {
    devaim,
    readPath: () => readDiffPath(host) ?? null,
    ask: async (file: string, item = OWN) => {
      mounted.update({ ...props, lastShow: { item, file } });
      await settle();
    },
  };
}

const chooseView = async (name: string) => {
  await userEvent.click(screen.getByRole('radio', { name }));
  await settle();
};
const chooseFile = async (path: string) => {
  await userEvent.click(within(screen.getByRole('group', { name: 'Changed files' })).getByTitle(path));
  await settle();
};
const readView = () => screen.getByRole<HTMLInputElement>('radio', { checked: true }).labels?.[0]?.textContent.trim();
const isSaid = (file: string) => screen.queryByText(`Nothing changes in ${file} on this branch, or git ignores this file.`) !== null;
const refresh = async () => {
  await userEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
  await settle();
};

describe('a file that the window asks the Changes tab to open', () => {
  it.each([
    { view: 'Uncommitted', shown: 'Uncommitted' },
    { view: 'Whole branch', shown: 'Whole branch' },
    { view: 'By commit', shown: 'Whole branch' },
  ])('shows its latest change, from $view in $shown', async ({ view, shown }) => {
    const { ask, readPath, devaim } = await drawChanges();
    await chooseView(view);

    await ask('one.ts');

    expect({ path: readPath(), view: readView(), scope: devaim.fetchDiff.mock.lastCall?.[2] }).toEqual({
      path: 'one.ts',
      view: shown,
      scope: { kind: 'uncommitted' },
    });
  });

  it('leaves the uncommitted changes for a file that is only in a commit', async () => {
    const { ask, readPath } = await drawChanges(() => ({ ...CHANGES, uncommitted: [TWO] }));
    await chooseView('Uncommitted');

    await ask('one.ts');

    expect({ path: readPath(), view: readView() }).toEqual({ path: 'one.ts', view: 'Whole branch' });
  });

  it('opens on its branch, although a file of the same path changed in the other one', async () => {
    const { ask, readPath, devaim } = await drawChanges((worktreePath) =>
      worktreePath === SIDE ? generateBranchChanges({ uncommitted: [SIDE_FILE, ONE] }) : CHANGES,
    );

    await ask('one.ts', SIDE);

    expect({ path: readPath(), worktree: devaim.fetchDiff.mock.lastCall?.[3]?.worktreePath }).toEqual({
      path: 'one.ts',
      worktree: SIDE,
    });
  });

  it('is read at once when the last read of the changes is older than its change', async () => {
    let changes = generateBranchChanges({ uncommitted: [TWO] });
    const { ask, readPath, devaim } = await drawChanges(() => changes);
    const { length: readsBefore } = devaim.fetchChanges.mock.calls;
    changes = CHANGES;

    await ask('one.ts');

    expect({ path: readPath(), reads: devaim.fetchChanges.mock.calls.length - readsBefore, isSaid: isSaid('one.ts') }).toEqual({
      path: 'one.ts',
      reads: 1,
      isSaid: false,
    });
  });

  it('says when nothing changes in it, in place of the last file, and shows it once something does', async () => {
    let changes = generateBranchChanges({ uncommitted: [TWO] });
    const { ask, readPath } = await drawChanges(() => changes);
    await chooseFile('two.ts');

    await ask('one.ts');
    const whenUnchanged = { path: readPath(), isSaid: isSaid('one.ts') };
    changes = CHANGES;
    await refresh();

    expect({ whenUnchanged, path: readPath(), isSaid: isSaid('one.ts') }).toEqual({
      whenUnchanged: { path: null, isSaid: true },
      path: 'one.ts',
      isSaid: false,
    });
  });

  it('is forgotten once the user goes to another file', async () => {
    let changes = generateBranchChanges({ uncommitted: [TWO] });
    const { ask, readPath } = await drawChanges(() => changes);
    await ask('one.ts');

    await chooseFile('two.ts');
    changes = CHANGES;
    await refresh();

    expect({ path: readPath(), isSaid: isSaid('one.ts') }).toEqual({ path: 'two.ts', isSaid: false });
  });
});
