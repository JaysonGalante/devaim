import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { BranchPullRequest, InvokeApi, RepositoryPullRequests } from '#shared/contract';
import { answerWhenTold } from '#test-support/answers.ts';
import { pickBranch } from '#test-support/branch-picker.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateBranchChanges, generateBranchCommit, generateProjectBranch } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateDiffOfFile } from '#test-support/generators/diff-of-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { buildOpeningRequest } from '../domain/agent-requests.ts';
import { ChangesView } from '../index.ts';

const PROJECT = generateProject({ type: 'feature', branch: 'dev-1', repositoryId: 'default', branches: [] });
const DRAFT = generateChangedFile({ path: 'draft.ts' });
const DONE = generateChangedFile({ path: 'done.ts', status: 'A' });
const COMMIT = generateBranchCommit({ files: [DONE] });
const CHANGES = generateBranchChanges({
  uncommitted: [DRAFT],
  committed: { files: [DONE], commits: [COMMIT], hasOlderCommits: false },
});
const OPEN = generateBranchPullRequest({ headRefName: 'dev-1', number: 201, title: 'feat: archive', checks: 'passed' });
const MERGED: BranchPullRequest = { ...OPEN, state: 'merged', headHash: COMMIT.hash, closedAt: '2026-01-06T10:00:00Z' };
const DIFF = generateDiffOfFile('@@ -1,2 +1,3 @@\n start();\n+check(cards);\n end();\n');

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
});

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

const onGithub = (...pullRequests: BranchPullRequest[]): RepositoryPullRequests[] => [{ repositoryId: 'default', pullRequests }];

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}

// Mounts the tab, shown, on a branch that has a file not committed yet and a commit, each with DIFF.
async function drawChanges(calls: Partial<InvokeApi>, project = PROJECT) {
  const devaim = createFakeDevaim({
    fetchBranches: () =>
      Promise.resolve([generateProjectBranch({ worktreePath: PROJECT.worktreePath, name: PROJECT.branch, commits: [COMMIT] })]),
    fetchChanges: () => Promise.resolve(CHANGES),
    fetchDiff: () => Promise.resolve(DIFF),
    sendToAgent: () => Promise.resolve(),
    openExternal: () => Promise.resolve(),
    ...calls,
  });
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [project]);
  await app.mountScreen(ChangesView, { projectId: PROJECT.id, isShown: true });
  await settle();
  return { devaim };
}

const findRefresh = () => screen.getByRole('button', { name: /^Refresh/ });
const readCard = () => screen.queryByRole('group', { name: 'Pull request' })?.textContent.replaceAll(/\s+/g, ' ').trim() ?? null;

// Whether a line of the file can be commented on, by the button that shows on the line with the focus.
async function readCanComment(path: string): Promise<boolean> {
  await userEvent.click(within(screen.getByRole('group', { name: 'Changed files' })).getByTitle(path));
  await settle();
  within(screen.getByRole('grid')).getByText('check(cards);').closest<HTMLElement>('[data-line]')?.focus();
  await nextTick();
  return screen.queryByRole('button', { name: 'Comment on this line' }) !== null;
}

describe('the pull request, in Changes', () => {
  it('shows above the files, opens on GitHub, and is read again with them on Refresh', async () => {
    const reads = vi.fn().mockResolvedValueOnce(onGithub(OPEN)).mockResolvedValue(onGithub(MERGED));
    const { devaim } = await drawChanges({ fetchPullRequests: reads });
    const first = readCard();
    await userEvent.click(screen.getByRole('button', { name: 'Open on GitHub' }));

    await userEvent.click(findRefresh());
    await settle();

    expect({
      first,
      opened: devaim.openExternal.mock.calls,
      readsOfFiles: devaim.fetchChanges.mock.calls.length,
      after: readCard(),
    }).toEqual({
      first: '#201 feat: archiveCI passedOpen on GitHub',
      opened: [[OPEN.url]],
      readsOfFiles: 2,
      after: '#201 feat: archiveMergedIts lines take no new commentOpen on GitHub',
    });
  });

  it('gives its time to Refresh, which waits for GitHub, while the files show', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { call, answers } = answerWhenTold<[string], RepositoryPullRequests[]>();
    await drawChanges({ fetchPullRequests: call });
    const readState = () => ({
      refresh: findRefresh().getAttribute('aria-label'),
      isUnavailable: findRefresh().getAttribute('aria-disabled'),
      isBusy: document.querySelector('.changes-body')?.getAttribute('aria-busy'),
      hasFiles: screen.queryByTitle('draft.ts') !== null,
    });

    const whileRead = readState();
    vi.advanceTimersByTime(3 * 60 * 1000);
    answers[0]?.resolve(onGithub(OPEN));
    await settle();
    const onceRead = readState();

    expect({ whileRead, onceRead }).toEqual({
      whileRead: { refresh: 'Refresh, Reading…', isUnavailable: 'true', isBusy: null, hasFiles: true },
      onceRead: { refresh: 'Refresh, just now', isUnavailable: null, isBusy: null, hasFiles: true },
    });
  });

  it.each([
    { what: 'open', pullRequest: OPEN, expected: { committed: true, uncommitted: true } },
    { what: 'merged', pullRequest: MERGED, expected: { committed: false, uncommitted: true } },
  ])('takes comments on its lines while it is open only: $what', async ({ pullRequest, expected }) => {
    await drawChanges({ fetchPullRequests: () => Promise.resolve(onGithub(pullRequest)) });

    const answers = { committed: await readCanComment('done.ts'), uncommitted: await readCanComment('draft.ts') };

    expect(answers).toEqual(expected);
  });

  it('is asked to the agent when there is none', async () => {
    const { devaim } = await drawChanges({ fetchPullRequests: () => Promise.resolve(onGithub()) });
    const before = readCard();

    await userEvent.click(screen.getByRole('button', { name: 'Ask the agent to open the pull request' }));
    await settle();

    expect({ before, sent: devaim.sendToAgent.mock.calls, after: readCard() }).toEqual({
      before: 'No pull request yetAsk the agent to open the pull request',
      sent: [[PROJECT.id, buildOpeningRequest(null), { kind: 'pull-request', subject: null }]],
      after: 'You asked the agent to open the pull request.Ask again',
    });
  });

  it('is asked once, however often the user clicks while the agent takes the request', async () => {
    const { call, answers } = answerWhenTold<[string, string], undefined>();
    await drawChanges({ fetchPullRequests: () => Promise.resolve(onGithub()), sendToAgent: call });
    const button = screen.getByRole('button', { name: 'Ask the agent to open the pull request' });

    await userEvent.click(button);
    await settle();
    await userEvent.click(button);
    answers[0]?.resolve(undefined);
    await settle();

    expect({ sent: call.mock.calls.length, after: readCard() }).toEqual({
      sent: 1,
      after: 'You asked the agent to open the pull request.Ask again',
    });
  });

  it('says why the agent did not take the request, which can be sent again', async () => {
    await drawChanges({
      fetchPullRequests: () => Promise.resolve(onGithub()),
      sendToAgent: () => Promise.reject(new Error('The agent is busy')),
    });

    await userEvent.click(screen.getByRole('button', { name: 'Ask the agent to open the pull request' }));
    await settle();

    expect({ error: screen.getByRole('alert').textContent, card: readCard() }).toEqual({
      error: 'The agent is busy',
      card: 'No pull request yetAsk the agent to open the pull request',
    });
  });

  it('tells a screen reader once the agent opened it', async () => {
    const reads = vi.fn().mockResolvedValueOnce(onGithub()).mockResolvedValue(onGithub(OPEN));
    await drawChanges({ fetchPullRequests: reads });
    await userEvent.click(screen.getByRole('button', { name: 'Ask the agent to open the pull request' }));
    await settle();

    await userEvent.click(findRefresh());
    await settle();

    expect(screen.getAllByRole('status').map((status) => status.textContent)).toContain('The agent opened the pull request.');
  });

  it('stays asked when the user looks at another branch, even over an older one that is merged', async () => {
    const side = { branch: 'dev-1-side', worktreePath: '/worktrees/side', repositoryId: 'default', isAgentActive: false };
    const goneOn = { ...MERGED, headHash: 'f'.repeat(40), closedAt: '2026-01-01T10:00:00Z' };
    const { devaim } = await drawChanges({ fetchPullRequests: () => Promise.resolve(onGithub(goneOn)) }, { ...PROJECT, branches: [side] });
    await userEvent.click(screen.getByRole('button', { name: 'Ask the agent to open the pull request' }));
    await settle();

    await pickBranch('dev-1-side');
    const onSide = readCard();
    await pickBranch(PROJECT.branch);

    expect({ onSide, onTheWayBack: readCard(), sent: devaim.sendToAgent.mock.calls.length }).toEqual({
      onSide: 'No pull request yetAsk the agent to open the pull request',
      onTheWayBack: 'You asked the agent to open the pull request.Ask again',
      sent: 1,
    });
  });

  it('says why GitHub cannot be read, over the files, which go on', async () => {
    await drawChanges({ fetchPullRequests: () => Promise.reject(new Error('HTTP 502')) });

    expect({ error: screen.getByRole('alert').textContent, card: readCard(), hasFiles: screen.queryByTitle('draft.ts') !== null }).toEqual({
      error: 'HTTP 502',
      card: null,
      hasFiles: true,
    });
  });
});
