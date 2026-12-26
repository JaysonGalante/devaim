import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { GitTree } from '#shared/contract';
import { generateGitTree, generateGitTreeGroup, generateStackNode } from '#test-support/generators/git-tree.ts';
import { generatePullRequest } from '#test-support/generators/pull-request.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim, listOpenedUrls } from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from './support/project-steps.ts';
import { openSettingsSection } from './support/settings-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const ISSUE = { number: 103, title: 'Bulk archive of board cards' };
const LONG_GRAPH = Array.from({ length: 80 }, (_, index) => `* ${(0x1000000 + index).toString(16)} commit ${index}`).join('\n');
const GONE = generateStackNode({
  branch: 'dev-gone',
  isGone: true,
  worktreePath: '/worktrees/gone',
});
const PULL_REQUEST = generatePullRequest({
  number: 201,
  title: 'Archive: API',
  reviewDecision: 'APPROVED',
});
const STACK = generateStackNode({
  branch: 'dev-api',
  pullRequest: PULL_REQUEST,
  children: [
    generateStackNode({
      branch: 'dev-screen',
      pullRequest: generatePullRequest({
        number: 202,
        title: 'Archive: screen',
        reviewDecision: 'CHANGES_REQUESTED',
        isDraft: true,
      }),
      isCurrent: true,
      isAgentActive: true,
      children: [
        generateStackNode({
          branch: 'dev-docs',
          pullRequest: generatePullRequest({
            number: 203,
            title: 'Archive: docs',
            reviewDecision: 'REVIEW_REQUIRED',
          }),
        }),
      ],
    }),
    GONE,
  ],
});

describe('Git tree', () => {
  it('reads the tree when the tab first shows, and not each time it shows again', async () => {
    const devaim = await launchWithProject();
    const countReads = await countMainProcessCalls(devaim.app, 'fetchGitTree');
    const readsBefore = await countReads();

    await openGitTree(devaim);
    await findBranch(devaim, 'dev-103-bulk-archive-board-cards').waitFor();
    await devaim.page.getByRole('tab', { name: 'Issue', exact: true }).click();
    await devaim.page.getByRole('tab', { name: 'Git tree' }).click();
    await findBranch(devaim, 'dev-103-bulk-archive-board-cards').waitFor();

    assert.deepEqual({ readsBefore, reads: await countReads() }, { readsBefore: 0, reads: 1 });
  });

  it('shows each branch under the one it is stacked on, with its pull request and its state, then the commits', async () => {
    const devaim = await launchWithProject();
    const graph = '* 1a2b3c4 (HEAD -> dev-screen) feat: archive\n|\\\n* 5d6e7f8 feat: API';

    await openGitTree(
      devaim,
      generateGitTree([
        generateGitTreeGroup({
          baseBranch: 'dev',
          roots: [STACK],
          graph,
          ahead: 1,
          behind: 3,
        }),
      ]),
    );
    await findBranch(devaim, 'dev-api').waitFor();

    assert.deepEqual(
      {
        base: await findPanel(devaim).getByText('dev', { exact: true }).count(),
        branches: await listBranches(devaim),
        divergence: await findPanel(devaim)
          .getByText(/^This branch is/)
          .textContent(),
        graph: await findPanel(devaim).getByLabel('Commit graph', { exact: true }).textContent(),
      },
      {
        base: 1,
        branches: [
          '1 dev-api | #201 Archive: API | Approved',
          '2 dev-screen | #202 Archive: screen | Draft | Changes requested | This project | Agent here',
          '3 dev-docs | #203 Archive: docs | Review required',
          '2 dev-gone | No pull request yet | Worktree gone | Remove from list',
        ],
        divergence: 'This branch is 1 commit ahead of origin/dev, and 3 behind.',
        graph: `${graph}\n`,
      },
    );
  });

  it('names the repository of each stack when the branches are in several ones', async () => {
    const devaim = await launchWithProject();
    const web = generateGitTreeGroup({
      repositoryId: 'web',
      repo: null,
      repositoryName: 'web',
      baseBranch: 'main',
      roots: [generateStackNode({ branch: 'web-1' })],
    });

    await openGitTree(devaim, generateGitTree([generateGitTreeGroup({ graph: '* 1a2b3c4 feat: archive' }), web]));
    await findBranch(devaim, 'web-1').waitFor();

    assert.deepEqual(
      {
        headings: await findPanel(devaim).getByRole('heading').allTextContents(),
        graph: await findPanel(devaim).getByLabel('Commit graph for acme/demo').textContent(),
        emptyGraph: await findPanel(devaim).getByLabel('Commit graph for web').textContent(),
      },
      {
        headings: ['Pull request stackacme/demo', 'Commits on the stackacme/demo', 'Pull request stackweb', 'Commits on the stackweb'],
        graph: '* 1a2b3c4 feat: archive\n',
        emptyGraph: 'No commit on top of the base branch yet.',
      },
    );
  });

  it('opens a pull request in the browser', async () => {
    const devaim = await launchWithProject();
    await openGitTree(devaim, treeOf(STACK));

    await findPanel(devaim).getByRole('button', { name: '#201 Archive: API' }).click();
    await waitUntil(async () => (await listOpenedUrls(devaim.app)).length > 0);

    assert.deepEqual(await listOpenedUrls(devaim.app), [PULL_REQUEST.url]);
  });

  it('says why it cannot read the tree, then shows it on Refresh', async () => {
    const devaim = await launchWithProject();
    await answerMainProcessCalls(devaim.app, 'fetchGitTree', [{ error: 'gh: HTTP 502' }, { value: treeOf(STACK) }]);

    await devaim.page.getByRole('tab', { name: 'Git tree' }).click();
    const alert = findAlert(devaim);
    await alert.waitFor();
    const message = await alert.textContent();
    await findRefresh(devaim).click();
    await findBranch(devaim, 'dev-api').waitFor();

    assert.deepEqual({ message, isShownOnceRead: await alert.isVisible() }, { message: 'gh: HTTP 502', isShownOnceRead: false });
  });

  it('reads nothing for a project once deleted', async () => {
    const devaim = await launchWithProject();
    await openGitTree(devaim, treeOf(STACK));
    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('main').getByRole('button', { name: 'Delete', exact: true }).click();
    await devaim.page.getByRole('heading', { name: ISSUE.title }).waitFor({ state: 'detached' });
    const countReads = await countMainProcessCalls(devaim.app, 'fetchGitTree');

    await changeBaseBranch(devaim, 'main');
    await new Promise((resolve) => setTimeout(resolve, 500));

    assert.equal(await countReads(), 0);
  });
});

describe('Git tree, kept in place', () => {
  it('keeps the tree, the scroll and the focus while Refresh reads it, once for a double click', async () => {
    const devaim = await launchWithProject();
    await openGitTree(devaim, generateGitTree([generateGitTreeGroup({ roots: [STACK], graph: LONG_GRAPH })]));
    await scrollPanel(devaim, 120);
    const link = findPanel(devaim).getByRole('button', {
      name: '#203 Archive: docs',
    });
    await link.evaluate((button) => {
      button.focus({ preventScroll: true });
    });
    const updated = generateStackNode({
      ...STACK,
      pullRequest: { ...PULL_REQUEST, title: 'Archive: API, merged soon' },
    });
    await answerMainProcessCalls(devaim.app, 'fetchGitTree', [
      {
        value: generateGitTree([generateGitTreeGroup({ roots: [updated], graph: LONG_GRAPH })]),
      },
    ]);
    const countReads = await countMainProcessCalls(devaim.app, 'fetchGitTree');
    const release = await holdMainProcessCalls(devaim.app, 'fetchGitTree');

    // Two clicks that leave the focus where it is, as a click would move it to Refresh.
    await findRefresh(devaim).dispatchEvent('click');
    await devaim.page.getByRole('button', { name: 'Refresh', disabled: true }).waitFor();
    await findRefresh(devaim).dispatchEvent('click');
    const whileRead = {
      ...(await readPlace(devaim)),
      isLinkFocused: await waitForFocus(link),
    };
    await release();
    await findPanel(devaim).getByRole('button', { name: '#201 Archive: API, merged soon' }).waitFor();
    await devaim.page.getByRole('button', { name: 'Refresh', disabled: false }).waitFor();

    assert.deepEqual(
      {
        whileRead,
        onceRead: {
          ...(await readPlace(devaim)),
          isLinkFocused: await waitForFocus(link),
        },
        reads: await countReads(),
      },
      {
        whileRead: { branches: 4, scrollTop: 120, isLinkFocused: true },
        onceRead: { branches: 4, scrollTop: 120, isLinkFocused: true },
        reads: 1,
      },
    );
  });

  it('turns the arrow of Refresh while it reads, and draws three dots in its place with reduced motion', async () => {
    const devaim = await launchWithProject();
    await devaim.page.emulateMedia({ reducedMotion: 'no-preference' });
    await openGitTree(devaim);
    await findPanel(devaim).getByText('just now').waitFor();
    const atRest = await readRefreshIcons(devaim);
    const release = await holdMainProcessCalls(devaim.app, 'fetchGitTree');

    await findRefresh(devaim).click();
    await findPanel(devaim).getByText('Reading…').waitFor();
    const whileRead = await readRefreshIcons(devaim);
    await devaim.page.emulateMedia({ reducedMotion: 'reduce' });
    const withReducedMotion = await readRefreshIcons(devaim);
    await release();
    await findPanel(devaim).getByText('just now').waitFor();

    assert.deepEqual(
      { atRest, whileRead, withReducedMotion, onceRead: await readRefreshIcons(devaim) },
      {
        atRest: { turns: [], icons: 1, dots: 0 },
        whileRead: { turns: [Infinity], icons: 1, dots: 0 },
        withReducedMotion: { turns: [], icons: 1, dots: 3 },
        onceRead: { turns: [], icons: 1, dots: 0 },
      },
    );
  });

  it('keeps the focus when the agent adds a branch, and shows it', async () => {
    const devaim = await launchWithProject();
    await openGitTree(devaim);
    const link = findPanel(devaim).getByRole('button', { name: /^#202 / });
    await link.focus();

    writeBranches(devaim, ['side']);
    await findBranch(devaim, 'side').waitFor();

    assert.equal(await waitForFocus(link), true);
  });

  it('keeps the tree when Refresh fails, and says why above it, until a read works', async () => {
    const devaim = await launchWithProject();
    await openGitTree(devaim, treeOf(STACK));
    await answerMainProcessCalls(devaim.app, 'fetchGitTree', [{ error: 'gh: HTTP 502' }, { value: treeOf(STACK) }]);

    await findRefresh(devaim).click();
    const alert = findAlert(devaim);
    await alert.waitFor();
    const onceFailed = {
      message: await alert.textContent(),
      branches: (await listBranches(devaim)).length,
    };
    await findRefresh(devaim).click();
    await alert.waitFor({ state: 'hidden' });

    assert.deepEqual(
      { onceFailed, branches: (await listBranches(devaim)).length },
      { onceFailed: { message: 'gh: HTTP 502', branches: 4 }, branches: 4 },
    );
  });

  it('says why it cannot remove a branch from the list, and shows the reason in a tree scrolled down', async () => {
    const devaim = await launchWithProject();
    const branches = Array.from({ length: 30 }, () => generateStackNode());
    await openGitTree(devaim, generateGitTree([generateGitTreeGroup({ roots: [...branches, GONE] })]));
    await answerMainProcessCalls(devaim.app, 'removeTrackedBranch', [{ error: 'EACCES: branches.json' }]);
    const remove = findRemove(devaim, GONE.branch);

    await remove.click();
    const alert = findAlert(devaim);
    await alert.waitFor();

    assert.deepEqual(
      {
        message: await alert.textContent(),
        isInView: await isInView(alert),
        isButtonFocused: await waitForFocus(remove),
        isButtonEnabled: await remove.isEnabled(),
      },
      {
        message: 'EACCES: branches.json',
        isInView: true,
        isButtonFocused: true,
        isButtonEnabled: true,
      },
    );
  });

  it('gives the focus to the next branch to remove, then to Refresh when none is left', async () => {
    const devaim = await launchWithProject();
    writeBranches(devaim, ['gone-one', 'gone-two', 'gone-three']);
    await openGitTree(devaim);
    await findRemove(devaim, 'gone-three').waitFor();

    await findRemove(devaim, 'gone-two').click();
    const isNextFocused = await waitForFocus(findRemove(devaim, 'gone-three'));
    await findRemove(devaim, 'gone-three').click();
    const isLastFocused = await waitForFocus(findRemove(devaim, 'gone-one'));
    await findRemove(devaim, 'gone-one').click();
    const isRefreshFocused = await waitForFocus(findRefresh(devaim));

    assert.deepEqual(
      {
        isNextFocused,
        isLastFocused,
        isRefreshFocused,
        left: await findPanel(devaim).getByText('Remove from list').count(),
      },
      {
        isNextFocused: true,
        isLastFocused: true,
        isRefreshFocused: true,
        left: 0,
      },
    );
  });

  it('follows the base branch of the repository, changed in Settings', async () => {
    const devaim = await launchWithProject();
    await openGitTree(devaim, treeOf(STACK));
    await answerMainProcessCalls(devaim.app, 'fetchGitTree', [
      {
        value: generateGitTree([generateGitTreeGroup({ baseBranch: 'release', roots: [STACK] })]),
      },
    ]);

    await changeBaseBranch(devaim, 'release');
    await waitUntil(() => findPanel(devaim).getByText('release', { exact: true }).isVisible());

    assert.equal(await findPanel(devaim).getByText('release', { exact: true }).isVisible(), true);
  });
});

async function launchWithProject(): Promise<DevaimSession> {
  const devaim = await launchDevaim();
  after(() => devaim.close());
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, {
    issueTitle: ISSUE.title,
    typeLabel: 'domain.projectTypes.feature.label',
  });
  return devaim;
}

function treeOf(root: GitTree['stack']['root']): GitTree {
  return generateGitTree([generateGitTreeGroup({ roots: [root] })]);
}

// Opens the tab, on the tree given, or on the one of the demo repository.
async function openGitTree(devaim: DevaimSession, tree?: GitTree): Promise<void> {
  if (tree) await answerMainProcessCalls(devaim.app, 'fetchGitTree', [{ value: tree }]);
  await devaim.page.getByRole('tab', { name: 'Git tree' }).click();
  await findPanel(devaim).getByRole('listitem').first().waitFor();
}

function findPanel(devaim: DevaimSession): Locator {
  return devaim.page.getByRole('tabpanel', { name: 'Git tree' });
}

function findRefresh(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('button', { name: 'Refresh' });
}

// How often each icon of Refresh turns, the icons it shows, and their dots.
function readRefreshIcons(devaim: DevaimSession): Promise<{ turns: unknown[]; icons: number; dots: number }> {
  return findRefresh(devaim).evaluate((button) => ({
    turns: button.getAnimations({ subtree: true }).map((animation) => animation.effect?.getTiming().iterations),
    icons: [...button.querySelectorAll('svg')].filter((icon) => icon.checkVisibility()).length,
    dots: [...button.querySelectorAll('circle')].filter((dot) => dot.checkVisibility()).length,
  }));
}

function findAlert(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('alert').filter({ visible: true });
}

function findBranch(devaim: DevaimSession, branch: string): Locator {
  return findPanel(devaim).getByRole('listitem').getByText(branch, { exact: true });
}

function findRemove(devaim: DevaimSession, branch: string): Locator {
  return findPanel(devaim).getByRole('button', {
    name: `Remove ${branch} from list`,
    exact: true,
  });
}

// Each branch with how deep it is in the stack, then what its line shows.
function listBranches(devaim: DevaimSession): Promise<string[]> {
  return findPanel(devaim)
    .getByRole('listitem')
    .evaluateAll((items) =>
      items.map((item) => {
        const line = [...(item.firstElementChild?.children ?? [])].map((child) => child.textContent);
        let depth = 1;
        for (let parent = item.parentElement?.closest('li'); parent; parent = parent.parentElement?.closest('li')) depth += 1;
        return `${depth} ${line.join(' | ')}`;
      }),
    );
}

// The box of the tab that scrolls: the parent of the first card.
function findScrollBox(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('heading', { name: 'Pull request stack' }).first().locator('xpath=ancestor::section[1]/..');
}

async function scrollPanel(devaim: DevaimSession, scrollTop: number): Promise<void> {
  await findScrollBox(devaim).evaluate((box, top) => {
    box.scrollTop = top;
  }, scrollTop);
}

async function readPlace(devaim: DevaimSession): Promise<{ branches: number; scrollTop: number | null }> {
  const branches = (await listBranches(devaim)).length;
  return {
    branches,
    scrollTop: branches === 0 ? null : await findScrollBox(devaim).evaluate((box) => box.scrollTop),
  };
}

async function isInView(element: Locator): Promise<boolean> {
  const isShown = () =>
    element.evaluate((candidate) => {
      const { left, top } = candidate.getBoundingClientRect();
      return candidate.contains(document.elementFromPoint(left + 1, top + 1));
    });
  await waitUntil(isShown);
  return isShown();
}

// Lists branches whose worktree is gone, as the agent does.
function writeBranches(devaim: DevaimSession, branches: string[]): void {
  const { worktreePath } = devaim.fetchProject(ISSUE.number);
  const entries = branches.map((branch) => ({
    branch,
    worktreePath: path.join(path.dirname(worktreePath), `worktree-of-${branch}`),
  }));
  fs.writeFileSync(path.join(worktreePath, '.devaim', 'branches.json'), JSON.stringify({ branches: entries }));
}

// In Settings, then comes back to the project when it is still there.
async function changeBaseBranch(devaim: DevaimSession, baseBranch: string): Promise<void> {
  await openSettingsSection(devaim, 'Repositories');
  await devaim.page.getByRole('button', { name: 'Edit repo', exact: true }).click();
  const form = devaim.page.getByRole('form', { name: 'repo', exact: true });
  await form.getByLabel('Base branch', { exact: true }).fill(baseBranch);
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await form.waitFor({ state: 'detached' });
  const project = findSidebarProject(devaim, ISSUE.title);
  if (await project.isVisible()) await project.click();
}
