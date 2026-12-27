import { describe, expect, it, vi } from 'vitest';
import { defineComponent, nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { GitTree, InvokeApi, Project } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateGitTree, generateGitTreeGroup, generateStackNode } from '#test-support/generators/git-tree.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { gitTreeQuery } from './queries.ts';
import { useGitTree } from './use-git-tree.ts';

const GONE = '/worktrees/gone';
const OTHER_GONE = '/worktrees/other-gone';
const PROJECT = generateProject({
  branches: [GONE, OTHER_GONE].map((worktreePath) => ({
    branch: worktreePath,
    worktreePath,
    repositoryId: 'default',
    isAgentActive: false,
  })),
});
const without = (worktreePath: string): Project => ({
  ...PROJECT,
  branches: (PROJECT.branches ?? []).filter((branch) => branch.worktreePath !== worktreePath),
});
// The tree of the project, with the branches whose worktree is gone.
const treeWith = (...worktreePaths: string[]): GitTree =>
  generateGitTree([
    generateGitTreeGroup({
      roots: worktreePaths.map((worktreePath) => generateStackNode({ branch: worktreePath, isGone: true, worktreePath })),
    }),
  ]);
const BEFORE = treeWith(GONE, OTHER_GONE);
const AFTER = treeWith(OTHER_GONE);

// The tree of PROJECT once read: BEFORE. The next reads wait until the test answers them.
async function setUpTree(calls: Partial<InvokeApi> = {}) {
  const reads = answerWhenTold<[string], GitTree>();
  const devaim = createFakeDevaim({ fetchGitTree: reads.call, ...calls });
  const app = createScreenApp({ devaim });
  const { queryClient } = app.data;
  queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  const screen = await app.mountComposable(() => useGitTree(PROJECT.id));
  reads.answers[0]?.resolve(BEFORE);
  await settle();
  return { devaim, screen, reads };
}

// Lets what was answered reach the screen, and what it starts reach the main process.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve));
  await nextTick();
}

describe('useGitTree', () => {
  it('reads the tree of the project as it mounts', async () => {
    const reads = answerWhenTold<[string], GitTree>();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchGitTree: reads.call }) });

    const screen = await app.mountComposable(() => useGitTree(PROJECT.id));
    const whileRead = { tree: screen.tree.value, isReading: screen.isReading.value };
    reads.answers[0]?.resolve(BEFORE);
    await settle();

    expect({ whileRead, onceRead: { tree: screen.tree.value, isReading: screen.isReading.value }, calls: reads.call.mock.calls }).toEqual({
      whileRead: { tree: undefined, isReading: true },
      onceRead: { tree: BEFORE, isReading: false },
      calls: [[PROJECT.id]],
    });
  });

  it('keeps the tree while Refresh reads it again, once however often it is asked', async () => {
    const { screen, reads } = await setUpTree();

    void screen.refresh();
    void screen.refresh();
    await settle();
    const whileRead = { tree: screen.tree.value, isReading: screen.isReading.value, reads: reads.answers.length };
    reads.answers[1]?.resolve(AFTER);
    await settle();

    expect({ whileRead, tree: screen.tree.value }).toEqual({ whileRead: { tree: BEFORE, isReading: true, reads: 2 }, tree: AFTER });
  });

  it('reads the tree again when the branches of the project change', async () => {
    const { devaim, screen, reads } = await setUpTree();

    devaim.emit('projectUpdated', without(GONE));
    await settle();
    reads.answers[1]?.resolve(AFTER);
    await settle();

    expect({ tree: screen.tree.value, reads: reads.answers.length }).toEqual({ tree: AFTER, reads: 2 });
  });

  it('reads the tree once more when the agent adds a branch during its first read', async () => {
    const reads = answerWhenTold<[string], GitTree>();
    const devaim = createFakeDevaim({ fetchGitTree: reads.call });
    const app = createScreenApp({ devaim });
    app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [without(GONE)]);
    const screen = await app.mountComposable(() => useGitTree(PROJECT.id));

    devaim.emit('projectUpdated', PROJECT);
    await settle();
    reads.answers[0]?.resolve(AFTER);
    await settle();
    reads.answers[1]?.resolve(BEFORE);
    await settle();

    expect({ tree: screen.tree.value, reads: reads.answers.length }).toEqual({ tree: BEFORE, reads: 2 });
  });

  it('keeps the tree when a read fails, and says why until a read works', async () => {
    const { screen, reads } = await setUpTree();
    const failure = new Error('gh: HTTP 502');
    const readState = () => ({ tree: screen.tree.value, error: screen.error.value, failures: screen.failures.value });

    void screen.refresh();
    await settle();
    reads.answers[1]?.reject(failure);
    await settle();
    const onceFailed = readState();
    void screen.refresh();
    await settle();
    reads.answers[2]?.resolve(AFTER);
    await settle();

    expect({ onceFailed, onceRead: readState() }).toEqual({
      onceFailed: { tree: BEFORE, error: failure, failures: 1 },
      onceRead: { tree: AFTER, error: null, failures: 1 },
    });
  });

  it('removes a branch, and waits for the tree without it, read once', async () => {
    const removal = answerWhenTold<[string, string], Project>();
    const { devaim, screen, reads } = await setUpTree({ removeTrackedBranch: removal.call });
    const onRemoved = vi.fn();

    const removed = screen.remove(GONE).then(onRemoved);
    void screen.remove(GONE);
    const whileRemoved = [...screen.removingWorktrees.value];
    // The main process sends the project to the window, then answers.
    devaim.emit('projectUpdated', without(GONE));
    removal.answers[0]?.resolve(without(GONE));
    await settle();
    const whileRead = { removing: [...screen.removingWorktrees.value], isDone: onRemoved.mock.calls.length > 0 };
    reads.answers[1]?.resolve(AFTER);
    await removed;

    expect({
      whileRemoved,
      whileRead,
      onceRead: { removing: [...screen.removingWorktrees.value], tree: screen.tree.value, error: screen.error.value },
      removals: removal.call.mock.calls,
      reads: reads.answers.length,
    }).toEqual({
      whileRemoved: [GONE],
      whileRead: { removing: [GONE], isDone: false },
      onceRead: { removing: [], tree: AFTER, error: null },
      removals: [[PROJECT.id, GONE]],
      reads: 2,
    });
  });

  it('reads nothing more when the tree came without the branch before the main process answered', async () => {
    const removal = answerWhenTold<[string, string], Project>();
    const { devaim, screen, reads } = await setUpTree({ removeTrackedBranch: removal.call });

    const removed = screen.remove(GONE);
    devaim.emit('projectUpdated', without(GONE));
    await settle();
    reads.answers[1]?.resolve(AFTER);
    await settle();
    removal.answers[0]?.resolve(without(GONE));
    await removed;

    expect({ reads: reads.answers.length, removing: screen.removingWorktrees.value.size }).toEqual({ reads: 2, removing: 0 });
  });

  it('removes two branches side by side', async () => {
    const removal = answerWhenTold<[string, string], Project>();
    const { screen } = await setUpTree({ removeTrackedBranch: removal.call });

    const first = screen.remove(GONE);
    void screen.remove(OTHER_GONE);
    const bothRemoved = [...screen.removingWorktrees.value];
    removal.answers[0]?.reject(new Error('EACCES'));
    await first;

    expect({ bothRemoved, left: [...screen.removingWorktrees.value] }).toEqual({ bothRemoved: [GONE, OTHER_GONE], left: [OTHER_GONE] });
  });

  it.each([
    {
      next: 'Refresh',
      act: (screen: ReturnType<typeof useGitTree>) => {
        void screen.refresh();
      },
    },
    { next: 'the next removal', act: (screen: ReturnType<typeof useGitTree>) => void screen.remove(OTHER_GONE) },
  ])('says why a branch cannot be removed until $next, and lets the user try again', async ({ act }) => {
    const removal = answerWhenTold<[string, string], Project>();
    const { screen, reads } = await setUpTree({ removeTrackedBranch: removal.call });
    const failure = new Error('EACCES: branches.json');

    const removed = screen.remove(GONE);
    removal.answers[0]?.reject(failure);
    await removed;
    const onceFailed = { error: screen.error.value, failures: screen.failures.value, removing: screen.removingWorktrees.value.size };
    const readsOnceFailed = reads.answers.length;
    act(screen);

    expect({ onceFailed, readsOnceFailed, errorAfter: screen.error.value }).toEqual({
      onceFailed: { error: failure, failures: 1, removing: 0 },
      readsOnceFailed: 1,
      errorAfter: null,
    });
  });

  it('lets the user try again when the tree cannot be read after a removal, and reads it once', async () => {
    const { screen, reads } = await setUpTree({ removeTrackedBranch: () => Promise.resolve(without(GONE)) });
    const failure = new Error('gh: HTTP 502');

    const removed = screen.remove(GONE);
    await settle();
    reads.answers[1]?.reject(failure);
    await removed;

    expect({ error: screen.error.value, removing: screen.removingWorktrees.value.size, reads: reads.answers.length }).toEqual({
      error: failure,
      removing: 0,
      reads: 2,
    });
  });

  it('says why a branch cannot be removed rather than why an earlier read failed', async () => {
    const removalFailure = new Error('EACCES: branches.json');
    const { screen, reads } = await setUpTree({ removeTrackedBranch: () => Promise.reject(removalFailure) });
    void screen.refresh();
    await settle();
    reads.answers[1]?.reject(new Error('gh: HTTP 502'));
    await settle();

    await screen.remove(GONE);

    expect({ error: screen.error.value, failures: screen.failures.value }).toEqual({ error: removalFailure, failures: 2 });
  });

  it('forgets the tree with its tab, and no other, so that the next tab of the project shows nothing older', async () => {
    const reads = answerWhenTold<[string], GitTree>();
    const devaim = createFakeDevaim({ fetchGitTree: reads.call });
    const app = createScreenApp({ devaim });
    const otherKey = gitTreeQuery(devaim, 'other-project').queryKey;
    app.data.queryClient.setQueryData(otherKey, AFTER);
    const mountTab = async () => {
      let tab: ReturnType<typeof useGitTree> | undefined;
      const { mounted } = await app.mountScreen(
        defineComponent(() => {
          tab = useGitTree(PROJECT.id);
          return () => null;
        }),
        {},
      );
      return { mounted, readTree: () => tab?.tree.value };
    };
    const first = await mountTab();
    reads.answers[0]?.resolve(BEFORE);
    await settle();

    first.mounted.unmount();
    await nextTick();
    const second = await mountTab();

    expect({
      first: first.readTree(),
      second: second.readTree(),
      reads: reads.answers.length,
      otherProject: app.data.queryClient.getQueryData(otherKey),
    }).toEqual({ first: BEFORE, second: undefined, reads: 2, otherProject: AFTER });
  });

  it('opens a pull request in the browser', async () => {
    const openExternal = vi.fn(() => Promise.resolve());
    const { screen } = await setUpTree({ openExternal });

    screen.openPullRequest('https://github.com/acme/demo/pull/201');

    expect(openExternal.mock.calls).toEqual([['https://github.com/acme/demo/pull/201']]);
  });
});
