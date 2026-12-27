import { focusManager } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { BranchPullRequest, InvokeApi, Project, ProjectActivity, ProjectBranch } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateProjectBranch } from '#test-support/generators/branch-changes.ts';
import { generatePageNode } from '#test-support/generators/page-node.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useLiveStatuses } from './use-live-statuses.ts';

const MINUTE_MS = 60_000;
const ENDED_AT = '2026-01-05T10:00:00.000Z';
const WORKING: ProjectActivity = { kind: 'working', since: null, reviewId: null };
const FINISHED: ProjectActivity = { kind: 'idle', lastTurn: { endedAt: ENDED_AT, outcome: 'succeeded' } };

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

async function settle(): Promise<void> {
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(20);
  else await new Promise((resolve) => setTimeout(resolve, 20));
  await nextTick();
}

const inShop = (overrides: Partial<Project>) => generateProject({ repositoryId: 'shop', branch: String(overrides.id), ...overrides });
const branchOf = (project: Project, commits = 1) =>
  generateProjectBranch({
    name: project.branch,
    worktreePath: project.worktreePath,
    repositoryId: project.repositoryId,
    commits: Array.from({ length: commits }, (_, index) => ({ hash: `${project.id}-${String(index)}`, committedAt: ENDED_AT })),
  });

// The live statuses of these projects, with nothing to say of them but what calls gives.
async function openStatuses(projects: Project[] | undefined, calls: Partial<InvokeApi> = {}) {
  localStorage.setItem('seenProjectsSince', '0');
  const devaim = createFakeDevaim({
    listProjects: () => new Promise(() => {}),
    fetchProjectActivities: () => Promise.resolve({}),
    readDevaimFile: () => Promise.resolve(null),
    readConfluenceTree: () => Promise.resolve(null),
    fetchBranches: (projectId) =>
      Promise.resolve((projects ?? []).filter(({ id }) => id === projectId).map((project) => branchOf(project))),
    fetchRepositoryPullRequests: () => Promise.resolve(null),
    ...calls,
  });
  const app = createScreenApp({ devaim });
  const listProjects = (listed: Project[]) => app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, listed);
  if (projects) listProjects(projects);
  const live = await app.mountComposable(useLiveStatuses);
  await settle();
  return {
    devaim,
    live,
    listProjects,
    readKinds: () => live.statuses.value?.map(({ project, status }) => [project.id, status.kind]),
  };
}

describe('useLiveStatuses', () => {
  it('puts together what the agents, their files, Confluence, git and GitHub say of each project, the most urgent first', async () => {
    const projects = [
      inShop({ id: 'idle' }),
      inShop({ id: 'pages', type: 'dri' }),
      inShop({ id: 'approved' }),
      inShop({ id: 'works' }),
      inShop({ id: 'finished' }),
      inShop({ id: 'asks', type: 'dri' }),
      inShop({ id: 'fix', type: 'bug' }),
      inShop({ id: 'ci' }),
    ];
    const files: Record<string, object> = {
      'asks dri-status.json': { questions: [{ question: 'Who?' }, { question: 'When?', status: 'answered' }] },
      'fix investigation-status.json': { status: 'done', confidence: 92 },
    };

    const { live } = await openStatuses(projects, {
      fetchProjectActivities: () => Promise.resolve({ works: WORKING, finished: FINISHED }),
      readDevaimFile: (projectId, fileName) => {
        const file = files[`${projectId} ${fileName}`];
        return Promise.resolve(file ? JSON.stringify(file) : null);
      },
      readConfluenceTree: (projectId) =>
        Promise.resolve(projectId === 'pages' ? { syncedAt: ENDED_AT, root: generatePageNode({ localState: 'changed' }) } : null),
      fetchRepositoryPullRequests: (repositoryId) =>
        Promise.resolve({
          repositoryId,
          pullRequests: [
            generateBranchPullRequest({ number: 1, headRefName: 'approved', reviewDecision: 'APPROVED' }),
            generateBranchPullRequest({ number: 2, headRefName: 'ci', checks: 'failed' }),
          ],
        }),
    });

    expect(live.statuses.value?.map(({ project, status }) => ({ id: project.id, ...status }))).toMatchObject([
      { id: 'ci', kind: 'checks-failed', pullRequest: { number: 2 } },
      { id: 'fix', kind: 'fix-to-pick', confidence: 92 },
      { id: 'asks', kind: 'open-questions', count: 1 },
      { id: 'finished', kind: 'agent-finished', endedAt: ENDED_AT },
      { id: 'works', kind: 'working' },
      { id: 'approved', kind: 'in-review', pullRequest: { number: 1 } },
      { id: 'pages', kind: 'pages-copied', haveLocalChanges: true },
      { id: 'idle', kind: 'idle' },
    ]);
  });

  it('follows the agents and their files as they change', async () => {
    const { devaim, readKinds } = await openStatuses([inShop({ id: 'one', type: 'bug' }), inShop({ id: 'two' })]);
    const before = readKinds();

    devaim.emit('devaimFileChanged', { projectId: 'one', fileName: 'investigation-status.json', content: '{"status":"done"}' });
    devaim.emit('projectActivityChanged', { projectId: 'two', activity: WORKING });
    await settle();

    expect([before, readKinds()]).toEqual([
      [
        ['one', 'idle'],
        ['two', 'idle'],
      ],
      [
        ['one', 'fix-to-pick'],
        ['two', 'working'],
      ],
    ]);
  });

  it('reads each file only for the projects that have it', async () => {
    const { devaim } = await openStatuses(
      ['bug', 'dri', 'feature', 'free'].map((type) => inShop({ id: type, type: type as Project['type'] })),
    );

    expect({ files: devaim.readDevaimFile.mock.calls, trees: devaim.readConfluenceTree.mock.calls }).toEqual({
      files: [
        ['bug', 'investigation-status.json'],
        ['dri', 'dri-status.json'],
      ],
      trees: [['dri']],
    });
  });

  it.each([
    { what: 'the activities', calls: { fetchProjectActivities: () => new Promise<never>(() => {}) } },
    {
      what: 'the investigations',
      calls: { readDevaimFile: (id: string) => (id === 'bug' ? new Promise<never>(() => {}) : Promise.resolve(null)) },
    },
    {
      what: 'the status of the DRI projects',
      calls: { readDevaimFile: (id: string) => (id === 'dri' ? new Promise<never>(() => {}) : Promise.resolve(null)) },
    },
  ])('gives nothing until it has read $what once', async ({ calls }) => {
    const { live } = await openStatuses([inShop({ id: 'bug', type: 'bug' }), inShop({ id: 'dri', type: 'dri' })], calls);

    expect(live.statuses.value).toBeUndefined();
  });

  it('gives nothing until it knows the projects', async () => {
    const { live, listProjects, readKinds } = await openStatuses(undefined);
    const before = live.statuses.value;

    listProjects([inShop({ id: 'one' })]);
    await settle();

    expect([before, readKinds()]).toEqual([undefined, [['one', 'idle']]]);
  });

  it('knows at once that there is no project, without waiting for what the agents say', async () => {
    const { live } = await openStatuses([], { fetchProjectActivities: () => new Promise(() => {}) });

    expect(live.statuses.value).toEqual([]);
  });

  it('waits neither for git, nor for GitHub, nor for the copied pages, which can hang', async () => {
    const hang = () => new Promise<never>(() => {});

    const { live, readKinds } = await openStatuses([inShop({ id: 'one', type: 'dri' })], {
      ...{ fetchBranches: hang, fetchRepositoryPullRequests: hang, readConfluenceTree: hang },
    });

    expect({ kinds: readKinds(), isReading: live.github.isReading.value }).toEqual({ kinds: [['one', 'idle']], isReading: true });
  });

  it('keeps what an agent wrote last while it writes its file again', async () => {
    const { devaim, readKinds } = await openStatuses([inShop({ id: 'one', type: 'bug' })]);
    const write = async (content: string | null) => {
      devaim.emit('devaimFileChanged', { projectId: 'one', fileName: 'investigation-status.json', content });
      await settle();
      return readKinds()?.[0]?.[1];
    };

    expect([await write('{"status":'), await write('{"status":"done"}'), await write('{"status":"do'), await write(null)]).toEqual([
      ...['idle', 'fix-to-pick', 'fix-to-pick', 'idle'],
    ]);
  });

  it('reads the copied pages every minute, and not each time that one changes', async () => {
    vi.useFakeTimers({ now: Date.parse(ENDED_AT) });
    const { devaim } = await openStatuses([inShop({ id: 'one', type: 'dri' })]);
    for (let page = 1; page <= 50; page += 1) {
      devaim.emit('devaimFileChanged', { projectId: 'one', fileName: `confluence/pages/${String(page)}.md`, content: '# Page' });
    }
    await settle();
    const afterSync = devaim.readConfluenceTree.mock.calls.length;

    await vi.advanceTimersByTimeAsync(MINUTE_MS);

    expect([afterSync, devaim.readConfluenceTree.mock.calls.length]).toEqual([1, 2]);
  });

  it('gives what it knows when a read fails', async () => {
    const fail = () => Promise.reject(new Error('EACCES'));

    const { readKinds } = await openStatuses([inShop({ id: 'one', type: 'dri' }), inShop({ id: 'two', type: 'bug' })], {
      ...{ fetchProjectActivities: fail, readDevaimFile: fail, readConfluenceTree: fail, fetchBranches: fail },
    });

    expect(readKinds()).toEqual([
      ['one', 'idle'],
      ['two', 'idle'],
    ]);
  });

  it('shows a new project at once, and keeps the others, each with its own facts', async () => {
    const [first, second] = [inShop({ id: 'first', type: 'bug' }), inShop({ id: 'second', type: 'bug' })];
    const file = Promise.withResolvers<string>();
    const { listProjects, readKinds } = await openStatuses([second], {
      readDevaimFile: (projectId) => (projectId === 'second' ? Promise.resolve('{"status":"done"}') : file.promise),
    });

    listProjects([first, second]);
    await settle();
    const withNew = readKinds();
    file.resolve('{"status":"done"}');
    await settle();
    const onceRead = readKinds();
    listProjects([first]);
    await settle();

    expect({ withNew, onceRead, onceDeleted: readKinds() }).toEqual({
      withNew: [
        ['second', 'fix-to-pick'],
        ['first', 'idle'],
      ],
      onceRead: [
        ['first', 'fix-to-pick'],
        ['second', 'fix-to-pick'],
      ],
      onceDeleted: [['first', 'fix-to-pick']],
    });
  });

  it('has an ended turn seen once the user opens its project', async () => {
    localStorage.setItem('seenProject:seen', String(Date.parse(ENDED_AT)));
    localStorage.setItem('seenProject:seen-before', String(Date.parse(ENDED_AT) - 1));

    const { readKinds } = await openStatuses([inShop({ id: 'seen' }), inShop({ id: 'seen-before' })], {
      fetchProjectActivities: () => Promise.resolve({ seen: FINISHED, 'seen-before': FINISHED }),
    });

    expect(readKinds()).toEqual([
      ['seen-before', 'agent-finished'],
      ['seen', 'idle'],
    ]);
  });
});

describe('the pull requests of the live statuses', () => {
  const merged = generateBranchPullRequest({ headRefName: 'one', state: 'merged', headHash: 'one-1', closedAt: ENDED_AT });

  it('are never those of another project, nor those of a branch of the same name in another repository', async () => {
    const shop = inShop({ id: 'one', branches: [{ branch: 'one-api', worktreePath: '/w/api', repositoryId: 'api' }] });
    const { live, devaim } = await openStatuses([shop, inShop({ id: 'two' })], {
      fetchBranches: () => Promise.reject(new Error('git failed')),
      fetchRepositoryPullRequests: (repositoryId) =>
        Promise.resolve({
          repositoryId,
          pullRequests: [
            repositoryId === 'api'
              ? generateBranchPullRequest({ headRefName: 'two', checks: 'failed' })
              : generateBranchPullRequest({ headRefName: 'elsewhere', checks: 'failed' }),
          ],
        }),
    });

    expect({
      kinds: live.statuses.value?.map(({ status }) => status.kind),
      reads: devaim.fetchRepositoryPullRequests.mock.calls,
    }).toEqual({ kinds: ['idle', 'idle'], reads: [['shop'], ['api']] });
  });

  it('tell that the work is merged, until the branch goes on', async () => {
    const project = inShop({ id: 'one' });
    const openWith = async (commits: number) =>
      (
        await openStatuses([project], {
          fetchBranches: () =>
            Promise.resolve([{ ...branchOf(project, commits), commits: branchOf(project, commits).commits.toReversed() }]),
          fetchRepositoryPullRequests: (repositoryId) => Promise.resolve({ repositoryId, pullRequests: [merged] }),
        })
      ).readKinds();

    expect([await openWith(2), await openWith(3)]).toEqual([[['one', 'merged']], [['one', 'idle']]]);
  });

  it('do not tell that the work is merged until git says whether the branch went on', async () => {
    const project = inShop({ id: 'one' });
    const branches = Promise.withResolvers<ProjectBranch[]>();
    const { readKinds } = await openStatuses([project], {
      fetchBranches: () => branches.promise,
      fetchRepositoryPullRequests: (repositoryId) => Promise.resolve({ repositoryId, pullRequests: [merged] }),
    });
    const before = readKinds();

    branches.resolve([{ ...branchOf(project), commits: [{ hash: 'one-1', committedAt: ENDED_AT }] }]);
    await settle();

    expect([before, readKinds()]).toEqual([[['one', 'idle']], [['one', 'merged']]]);
  });

  it('are not those of the base branch of the repository, such as a release, when a project works on it', async () => {
    const project = inShop({ id: 'one', branch: 'dev' });
    const release = generateBranchPullRequest({ headRefName: 'dev', baseRefName: 'main', checks: 'failed' });

    const { readKinds } = await openStatuses([project], {
      fetchRepositoryPullRequests: (repositoryId) => Promise.resolve({ repositoryId, pullRequests: [release] }),
    });

    expect(readKinds()).toEqual([['one', 'idle']]);
  });

  it('tell that a fix was picked, even once merged, when the branch went on', async () => {
    const project = inShop({ id: 'one', type: 'bug' });
    const openWith = async (pullRequests: BranchPullRequest[]) =>
      (
        await openStatuses([project], {
          readDevaimFile: () => Promise.resolve('{"status":"done"}'),
          fetchBranches: () => Promise.resolve([branchOf(project, 3)]),
          fetchRepositoryPullRequests: (repositoryId) => Promise.resolve({ repositoryId, pullRequests }),
        })
      ).readKinds();

    expect([await openWith([]), await openWith([merged]), await openWith([{ ...merged, headRefName: 'two' }])]).toEqual([
      [['one', 'fix-to-pick']],
      [['one', 'idle']],
      [['one', 'fix-to-pick']],
    ]);
  });

  it('are read every minute even while the window is hidden', async () => {
    vi.useFakeTimers({ now: Date.parse(ENDED_AT) });
    focusManager.setFocused(false);
    onTestFinished(() => {
      focusManager.setFocused(undefined);
    });
    const { devaim } = await openStatuses([inShop({ id: 'one' })]);

    await vi.advanceTimersByTimeAsync(MINUTE_MS + 100);

    expect([devaim.fetchBranches.mock.calls.length, devaim.fetchRepositoryPullRequests.mock.calls.length]).toEqual([2, 2]);
  });

  it('are read again every minute with the branches, and at once when the user asks, with the rest', async () => {
    vi.useFakeTimers({ now: Date.parse(ENDED_AT) });
    const { devaim, live } = await openStatuses([inShop({ id: 'one', type: 'dri' })]);
    const countReads = () =>
      [devaim.fetchBranches, devaim.fetchRepositoryPullRequests, devaim.readConfluenceTree, devaim.fetchProjectActivities].map(
        ({ mock }) => mock.calls.length,
      );
    const first = countReads();
    await vi.advanceTimersByTimeAsync(MINUTE_MS + 100);
    const aMinuteLater = countReads();

    live.readAgain();
    await settle();

    expect({ first, aMinuteLater, onceAsked: countReads() }).toEqual({
      first: [1, 1, 1, 1],
      aMinuteLater: [2, 2, 2, 1],
      onceAsked: [3, 3, 3, 2],
    });
  });

  it('come with why a repository cannot be read, and when the one read the longest ago was', async () => {
    vi.useFakeTimers({ now: Date.parse(ENDED_AT) });
    const failure = new Error('gh: HTTP 502');
    const readShop = vi.fn().mockResolvedValueOnce(null).mockRejectedValueOnce(failure).mockResolvedValue(null);
    const { live } = await openStatuses([generateProject({ id: 'two', repositoryId: 'api' }), inShop({ id: 'one' })], {
      fetchRepositoryPullRequests: (repositoryId) => (repositoryId === 'shop' ? (readShop() as Promise<null>) : Promise.resolve(null)),
    });
    const readGithub = () => ({ error: live.github.error.value, age: Date.now() - live.github.readAt.value > MINUTE_MS / 2 });
    const first = readGithub();
    await vi.advanceTimersByTimeAsync(MINUTE_MS);
    const failed = readGithub();
    await vi.advanceTimersByTimeAsync(MINUTE_MS);

    expect({ first, failed, last: readGithub() }).toEqual({
      first: { error: null, age: false },
      failed: { error: failure, age: true },
      last: { error: null, age: false },
    });
  });

  it('keep why a repository could not be read while it is read again, even one that never was', async () => {
    vi.useFakeTimers({ now: Date.parse(ENDED_AT) });
    const signedOut = new Error('gh: signed out');
    const badGateway = new Error('gh: HTTP 502');
    const { call: fetchRepositoryPullRequests, answers } = answerWhenTold<[string], null>();
    const { live } = await openStatuses([inShop({ id: 'one' })], { fetchRepositoryPullRequests });
    const read: unknown[] = [];
    const end = async (answer: (next: (typeof answers)[number] | undefined) => void) => {
      answer(answers.at(-1));
      await vi.advanceTimersByTimeAsync(20);
      read.push(live.github.error.value);
      await vi.advanceTimersByTimeAsync(MINUTE_MS);
      read.push(live.github.error.value);
    };

    await end((next) => next?.reject(signedOut));
    await end((next) => next?.reject(badGateway));
    await end((next) => next?.resolve(null));

    // Each time, once the read ends, then while the next one runs.
    expect(read).toEqual([signedOut, signedOut, badGateway, badGateway, null, null]);
    expect(answers).toHaveLength(4);
  });

  it('keep the same reason while several repositories that fail for different ones are read again', async () => {
    vi.useFakeTimers({ now: Date.parse(ENDED_AT) });
    const projects = [inShop({ id: 'one' }), generateProject({ id: 'two', repositoryId: 'api' })];
    // The first one takes longer to fail.
    const { live } = await openStatuses(projects, {
      fetchRepositoryPullRequests: (repositoryId) =>
        new Promise((_, reject) => {
          setTimeout(
            () => {
              reject(new Error(repositoryId));
            },
            repositoryId === 'shop' ? 2000 : 1000,
          );
        }),
    });
    const reasons = new Set<unknown>();
    await vi.advanceTimersByTimeAsync(3000);

    for (let seconds = 0; seconds < 130; seconds += 0.5) {
      reasons.add(live.github.error.value === null ? null : (live.github.error.value as Error).message);
      await vi.advanceTimersByTimeAsync(500);
    }

    expect(reasons.size).toBe(1);
  });

  it('have no time while there is none to read', async () => {
    const { live } = await openStatuses([]);

    expect([live.statuses.value, live.github.readAt.value]).toEqual([[], 0]);
  });
});
