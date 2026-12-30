import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateBranchChanges, generateProjectBranch } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import type { BranchChanges, InvokeApi, ProjectBranch } from '#shared/contract';
import { repositoryPullRequestsQuery } from './queries.ts';
import { useChangesSummary } from './use-changes-summary.ts';

const READ_INTERVAL_MS = 5000;

afterEach(() => {
  vi.useRealTimers();
});

describe('useChangesSummary', () => {
  it('reads the changes as the screen shows, then again and again while the agent works, and once it rests', async () => {
    vi.useFakeTimers();
    let fileCount = 0;
    const read = vi.fn(() => {
      fileCount += 1;
      return Promise.resolve(generateBranchChanges({ uncommitted: Array.from({ length: fileCount }, () => generateChangedFile()) }));
    });
    const [isShown, isWorking] = [shallowRef(false), shallowRef(false)];
    const project = generateProject();
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchChanges: read, fetchBranches: () => Promise.resolve([]) }) });
    const summary = await app.mountComposable(() =>
      useChangesSummary(() => project, { isShown: () => isShown.value, isWorking: () => isWorking.value }),
    );
    const told: Array<number | undefined> = [];
    const wait = async (delayMs: number) => {
      await nextTick();
      await vi.advanceTimersByTimeAsync(delayMs);
      told.push(summary.value?.fileCount);
    };

    await wait(READ_INTERVAL_MS);
    isShown.value = true;
    await wait(1);
    await wait(READ_INTERVAL_MS);
    isWorking.value = true;
    await wait(READ_INTERVAL_MS + 1);
    isWorking.value = false;
    await wait(1);
    await wait(READ_INTERVAL_MS);

    expect(told).toEqual([undefined, 1, 1, 2, 3, 3]);
  });

  it('compares the branch of the project with the one below it, once git told which', async () => {
    const [own, below] = ['/worktrees/own', '/worktrees/below'];
    const branches = Promise.withResolvers<ProjectBranch[]>();
    const read = vi.fn<InvokeApi['fetchChanges']>().mockResolvedValue(generateBranchChanges());
    const project = generateProject({
      worktreePath: own,
      branch: 'dev-2',
      branches: [{ branch: 'dev-1', worktreePath: below, repositoryId: 'default' }],
    });
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchChanges: read, fetchBranches: () => branches.promise }) });

    await app.mountComposable(() => useChangesSummary(() => project, { isShown: () => true, isWorking: () => false }));
    await settle();
    const early = read.mock.calls.length;
    branches.resolve([
      generateProjectBranch({ worktreePath: own, name: 'dev-2', stackedOn: below }),
      generateProjectBranch({ worktreePath: below, name: 'dev-1' }),
    ]);
    await settle();

    expect({ early, reads: read.mock.calls }).toEqual({
      early: 0,
      reads: [[project.id, { worktreePath: own, stackedOn: { name: 'dev-1' } }]],
    });
  });

  it('takes the branch below from what the Overview read on GitHub, and keeps the last count until the new one is read', async () => {
    const project = generateProject({ worktreePath: '/worktrees/own', branch: 'dev-2', repositoryId: 'default' });
    const next = Promise.withResolvers<BranchChanges>();
    const read = vi
      .fn<InvokeApi['fetchChanges']>()
      .mockResolvedValueOnce(generateBranchChanges({ uncommitted: [generateChangedFile(), generateChangedFile()] }))
      .mockReturnValueOnce(next.promise);
    const fetchBranches = () => Promise.resolve([generateProjectBranch({ name: 'dev-2', baseBranch: 'dev' })]);
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchChanges: read, fetchBranches }) });
    const summary = await app.mountComposable(() => useChangesSummary(() => project, { isShown: () => true, isWorking: () => false }));
    await settle();
    const counts = [summary.value?.fileCount];

    app.data.queryClient.setQueryData(repositoryPullRequestsQuery(app.data.git, 'default').queryKey, {
      repositoryId: 'default',
      pullRequests: [generateBranchPullRequest({ headRefName: 'dev-2', baseRefName: 'dev-1' })],
    });
    await settle();
    counts.push(summary.value?.fileCount);
    next.resolve(generateBranchChanges({ uncommitted: [generateChangedFile()] }));
    await settle();
    counts.push(summary.value?.fileCount);

    expect({ counts, places: read.mock.calls.map(([, place]) => place?.stackedOn?.name) }).toEqual({
      counts: [2, 2, 1],
      places: [undefined, 'dev-1'],
    });
  });

  it('goes on without the stack when git cannot tell the branches', async () => {
    const project = generateProject({ branches: [{ branch: 'dev-1', worktreePath: '/worktrees/below', repositoryId: 'default' }] });
    const read = vi.fn<InvokeApi['fetchChanges']>().mockResolvedValue(generateBranchChanges({ uncommitted: [generateChangedFile()] }));
    const fetchBranches = () => Promise.reject(new Error('git failed.'));
    const app = createScreenApp({ devaim: createFakeDevaim({ fetchChanges: read, fetchBranches }) });

    const summary = await app.mountComposable(() => useChangesSummary(() => project, { isShown: () => true, isWorking: () => false }));
    await settle();

    expect(summary.value?.fileCount).toBe(1);
  });
});

async function settle(): Promise<void> {
  for (let turn = 0; turn < 3; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}
