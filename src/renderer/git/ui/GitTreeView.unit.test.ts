import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { type MockInstance, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { GitTree, InvokeApi, Project, StackNode } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateGitTree, generateGitTreeGroup, generateStackNode } from '#test-support/generators/git-tree.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generatePullRequest } from '#test-support/generators/pull-request.ts';
import { REFRESH_BUTTON_PLACE, cloneWithRefreshButtonPlace, describeMarkup } from '#test-support/markup.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { GitTreeView } from '../index.ts';

const MINUTE_MS = 60 * 1000;
const GONE = ['one', 'two', 'three', 'four'];
const worktreeOf = (branch: string) => `/worktrees/${branch}`;
const PROJECT = generateProject({
  branches: GONE.map((branch) => ({ branch, worktreePath: worktreeOf(branch), repositoryId: 'default', isAgentActive: false })),
});
const STACK = generateStackNode({
  branch: 'dev-201',
  pullRequest: generatePullRequest({ number: 201, title: 'Archive: API', reviewDecision: 'APPROVED' }),
  children: [
    generateStackNode({
      branch: 'dev-202',
      pullRequest: generatePullRequest({ number: 202, title: 'Archive: screen', isDraft: true }),
      isCurrent: true,
      isAgentActive: true,
    }),
    generateStackNode({ branch: 'dev-gone', isGone: true, worktreePath: '/worktrees/dev-gone' }),
  ],
});
let scrollIntoView: MockInstance<Element['scrollIntoView']>;

beforeEach(() => {
  scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');
});

function treeOf(...roots: StackNode[]): GitTree {
  return generateGitTree([generateGitTreeGroup({ roots })]);
}

// Mounts the tab on a main process that answers the calls given. Without them, it lists the branches of PROJECT, whose
// worktrees are gone, and takes them off its list.
async function drawTree(calls: Partial<InvokeApi> = {}) {
  let project = PROJECT;
  const devaim = createFakeDevaim({
    fetchGitTree: () =>
      Promise.resolve(
        treeOf(...(project.branches ?? []).map(({ branch, worktreePath }) => generateStackNode({ branch, worktreePath, isGone: true }))),
      ),
    removeTrackedBranch: (_, worktreePath) => {
      project = { ...project, branches: (project.branches ?? []).filter((branch) => branch.worktreePath !== worktreePath) };
      return Promise.resolve(project);
    },
    ...calls,
  });
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  const { host } = await app.mountScreen(GitTreeView, { projectId: PROJECT.id });
  await settle();
  return { host, devaim };
}

// Lets what was answered reach the screen, and the focus move.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}

const findRefresh = () => screen.getByRole('button', { name: /^Refresh/ });

function findRemove(branch: string): HTMLElement {
  return screen.getByRole('button', { name: `Remove ${branch} from list` });
}

function describeHtml(html: string) {
  const template = document.createElement('div');
  template.innerHTML = html;
  return describeMarkup(template);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('GitTreeView', () => {
  it('draws the tree of a project in several repositories as the old window did, with a place for its errors', async () => {
    const own = generateGitTreeGroup({
      roots: [STACK],
      graph: '* 1a2b3c4 (HEAD -> dev-202) feat: archive\n|\\\n* 5d6e7f8 feat: API',
      ahead: 1,
    });
    const web = generateGitTreeGroup({
      repositoryId: 'web',
      repo: null,
      repositoryName: 'web',
      baseBranch: 'main',
      roots: [generateStackNode({ branch: 'web-1' })],
    });

    const { host } = await drawTree({ fetchGitTree: () => Promise.resolve(generateGitTree([own, web])) });

    // The markup of the old window, captured from devaim 0.7.0.
    const oldMarkup = [
      '<div class="git-tree-panel"><div class="panel-toolbar"><span class="panel-toolbar-title">Git tree</span><div class="toolbar-actions">',
      `${REFRESH_BUTTON_PLACE}</div></div><div class="panel-scroll">`,
      '<p class="form-error" role="alert" hidden></p>',
      '<section class="card"><div class="card-header"><h3 class="card-title">Pull request stack<span class="card-count">acme/demo</span></h3></div>',
      '<div class="stack-base mono">dev</div><ul class="stack-tree"><li><div class="stack-node"><span class="mono stack-branch">dev-201</span>',
      '<button class="link-button" type="button">#201 Archive: API</button><span class="pill tone-success">Approved</span></div><ul>',
      '<li><div class="stack-node is-current"><span class="mono stack-branch">dev-202</span>',
      '<button class="link-button" type="button">#202 Archive: screen</button><span class="pill">Draft</span>',
      '<span class="pill tone-accent">This project</span><span class="pill tone-success">Agent here</span></div></li>',
      '<li><div class="stack-node"><span class="mono stack-branch">dev-gone</span><span class="muted">No pull request yet</span>',
      '<span class="pill tone-warning">Worktree gone</span>',
      '<button class="button button-quiet button-small" type="button" aria-label="Remove dev-gone from list">Remove from list</button></div></li>',
      '</ul></li></ul></section>',
      '<section class="card"><div class="card-header"><h3 class="card-title">Commits on the stack<span class="card-count">acme/demo</span></h3></div>',
      '<p class="muted">This branch is 1 commit ahead of origin/dev, and 0 behind.</p>',
      '<pre class="graph-view" tabindex="0" aria-label="Commit graph for acme/demo">',
      '<span><span class="graph-edge">* </span><span class="graph-hash">1a2b3c4</span><span class="graph-decoration"> (HEAD -&gt; dev-202)</span>',
      '<span> feat: archive\n</span></span><span class="graph-edge">|\\\n</span>',
      '<span><span class="graph-edge">* </span><span class="graph-hash">5d6e7f8</span><span> feat: API\n</span></span></pre></section>',
      '<section class="card"><div class="card-header"><h3 class="card-title">Pull request stack<span class="card-count">web</span></h3></div>',
      '<div class="stack-base mono">main</div><ul class="stack-tree"><li><div class="stack-node">',
      '<span class="mono stack-branch">web-1</span><span class="muted">No pull request yet</span></div></li></ul></section>',
      '<section class="card"><div class="card-header"><h3 class="card-title">Commits on the stack<span class="card-count">web</span></h3></div>',
      '<p class="muted">This branch is 0 commits ahead of origin/main, and 0 behind.</p>',
      '<pre class="graph-view" tabindex="0" aria-label="Commit graph for web">',
      '<span class="muted">No commit on top of the base branch yet.</span></pre></section></div></div>',
    ].join('');
    expect(describeMarkup(cloneWithRefreshButtonPlace(host), (name, value) => (name === 'data-worktree' ? null : value))).toEqual(
      describeHtml(oldMarkup),
    );
    expect(await listAxeViolations(host)).toEqual([]);
  });

  it('tells where the agent works when the branches are in several repositories, one in each', async () => {
    const own = generateGitTreeGroup();
    const web = generateGitTreeGroup({ repositoryId: 'web', roots: [generateStackNode()] });

    await drawTree({ fetchGitTree: () => Promise.resolve(generateGitTree([own, web])) });

    expect(screen.getAllByText('Agent here')).toHaveLength(1);
  });

  it.each([
    { count: 'one branch', children: [], states: ['This project'] },
    { count: 'two branches', children: [generateStackNode()], states: ['This project', 'Agent here'] },
  ])('names no repository when there is one only, and tells where the agent works among $count', async ({ children, states }) => {
    const root = generateStackNode({ isCurrent: true, isAgentActive: true, children });

    const { host } = await drawTree({ fetchGitTree: () => Promise.resolve(treeOf(root)) });

    expect({
      headings: screen.getAllByRole('heading').map((heading) => heading.textContent),
      states: within(host)
        .queryAllByText(/^(This project|Agent here)$/)
        .map((state) => state.textContent),
      graph: screen.getByLabelText('Commit graph').textContent,
    }).toEqual({
      headings: ['Pull request stack', 'Commits on the stack'],
      states,
      graph: 'No commit on top of the base branch yet.',
    });
  });

  it('says that it reads the tree the first time, then only marks it busy, and Refresh says so, then when it was read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const reads = answerWhenTold<[string], GitTree>();
    const { host } = await drawTree({ fetchGitTree: reads.call });
    const readState = () => ({
      isLoadingTold: screen.queryByText('Loading the pull requests…') !== null,
      busyAreas: host.querySelectorAll('[aria-busy="true"]').length,
      refresh: findRefresh().getAttribute('aria-label'),
      isRefreshDisabled: findRefresh().getAttribute('aria-disabled') === 'true',
      branches: screen.queryAllByRole('listitem').length,
    });

    const first = readState();
    vi.advanceTimersByTime(MINUTE_MS);
    reads.answers[0]?.resolve(treeOf(STACK));
    await settle();
    const onceRead = readState();
    await userEvent.click(findRefresh());
    await settle();

    expect({ first, onceRead, refreshed: readState() }).toEqual({
      first: { isLoadingTold: true, busyAreas: 1, refresh: 'Refresh, Reading…', isRefreshDisabled: true, branches: 0 },
      onceRead: { isLoadingTold: false, busyAreas: 0, refresh: 'Refresh, just now', isRefreshDisabled: false, branches: 3 },
      refreshed: { isLoadingTold: false, busyAreas: 1, refresh: 'Refresh, Reading…', isRefreshDisabled: true, branches: 3 },
    });
  });

  it('says why it cannot read the tree, in place of the tree, and each time in an alert of its own', async () => {
    const { host } = await drawTree({ fetchGitTree: () => Promise.reject(new Error('gh: HTTP 502')) });
    const first = screen.getByRole('alert');
    const firstText = first.textContent;

    await userEvent.click(findRefresh());
    await settle();
    const second = screen.getByRole('alert');

    expect({
      texts: [firstText, second.textContent],
      isSameAlert: first === second,
      isLoadingTold: screen.queryByText('Loading the pull requests…') !== null,
      cards: host.querySelectorAll('section').length,
    }).toEqual({ texts: ['gh: HTTP 502', 'gh: HTTP 502'], isSameAlert: false, isLoadingTold: false, cards: 0 });
  });

  it.each([
    { read: 'Refresh fails', act: () => userEvent.click(findRefresh()), isScrolled: true },
    { read: 'a branch cannot be removed', act: () => userEvent.click(findRemove('one')), isScrolled: true },
    { read: 'the user asked for nothing', act: () => Promise.resolve(), isScrolled: false },
  ])('scrolls to the reason of a failure only when the user asked for something: $read', async ({ act, isScrolled }) => {
    let isFailing = false;
    const tree = treeOf(generateStackNode({ branch: 'one', worktreePath: worktreeOf('one'), isGone: true }));
    const { devaim } = await drawTree({
      fetchGitTree: () => (isFailing ? Promise.reject(new Error('gh: HTTP 502')) : Promise.resolve(tree)),
      removeTrackedBranch: () => Promise.reject(new Error('EACCES: branches.json')),
    });
    isFailing = true;
    if (!isScrolled) devaim.emit('projectUpdated', { ...PROJECT, branches: [] });

    await act();
    await settle();

    const alert = screen.getByRole('alert');
    expect({ hasReason: alert.textContent !== '', isScrolled: scrollIntoView.mock.contexts.includes(alert) }).toEqual({
      hasReason: true,
      isScrolled,
    });
  });

  it('opens the pull request of a branch, however deep it is in the stack', async () => {
    const openExternal = vi.fn(() => Promise.resolve());
    const deep = generateStackNode({ children: [generateStackNode({ children: [STACK] })] });
    await drawTree({ fetchGitTree: () => Promise.resolve(treeOf(deep)), openExternal });

    await userEvent.click(screen.getByRole('button', { name: '#202 Archive: screen' }));

    expect(openExternal.mock.calls).toEqual([['https://github.com/acme/demo/pull/202']]);
  });

  it('removes a branch stacked on another one, and marks it while it leaves', async () => {
    const removal = answerWhenTold<[string, string], Project>();
    const stacked = generateStackNode({ children: [generateStackNode({ children: STACK.children })] });
    await drawTree({ fetchGitTree: () => Promise.resolve(treeOf(stacked)), removeTrackedBranch: removal.call });

    await userEvent.click(findRemove('dev-gone'));

    expect({ calls: removal.call.mock.calls, isBusy: findRemove('dev-gone').getAttribute('aria-disabled') }).toEqual({
      calls: [[PROJECT.id, '/worktrees/dev-gone']],
      isBusy: 'true',
    });
  });

  it('keeps the focus on the button of a branch while it leaves the list, and marks this one only', async () => {
    const removal = answerWhenTold<[string, string], Project>();
    await drawTree({ removeTrackedBranch: removal.call });

    await userEvent.click(findRemove('two'));

    expect({
      isFocused: document.activeElement === findRemove('two'),
      disabled: GONE.filter((branch) => findRemove(branch).getAttribute('aria-disabled') === 'true'),
      calls: removal.call.mock.calls,
    }).toEqual({ isFocused: true, disabled: ['two'], calls: [[PROJECT.id, worktreeOf('two')]] });
  });

  it('gives the focus to the branch that takes the place of the removed one, or the last one, then to Refresh', async () => {
    await drawTree();
    const focused: Array<string | null> = [];

    for (const branch of ['two', 'four', 'three', 'one']) {
      await userEvent.click(findRemove(branch));
      await settle();
      focused.push(document.activeElement === findRefresh() ? 'Refresh' : (document.activeElement?.getAttribute('aria-label') ?? null));
    }

    expect(focused).toEqual(['Remove three from list', 'Remove three from list', 'Remove one from list', 'Refresh']);
  });

  it('gives the focus to no other branch when the removal fails after the user left the button', async () => {
    const removal = answerWhenTold<[string, string], Project>();
    await drawTree({ removeTrackedBranch: removal.call });
    await userEvent.click(findRemove('one'));
    findRemove('one').blur();

    removal.answers[0]?.reject(new Error('EACCES: branches.json'));
    await settle();

    expect({ focused: document.activeElement, reason: screen.getByRole('alert').textContent }).toEqual({
      focused: document.body,
      reason: 'EACCES: branches.json',
    });
  });

  it('leaves the focus where the user moved it while a branch left the list', async () => {
    const removal = answerWhenTold<[string, string], Project>();
    await drawTree({ removeTrackedBranch: removal.call });
    await userEvent.click(findRemove('one'));
    findRemove('three').focus();

    removal.answers[0]?.resolve({ ...PROJECT, branches: PROJECT.branches?.slice(1) });
    await settle();

    expect(document.activeElement).toBe(findRemove('three'));
  });
});
