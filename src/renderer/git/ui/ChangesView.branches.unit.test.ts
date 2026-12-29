import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { BranchPullRequest, ChangesPlace, InvokeApi, Project } from '#shared/contract';
import { findBranchPicker, pickBranch } from '#test-support/branch-picker.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateBranchChanges, generateBranchCommit, generateProjectBranch } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateDiffOfFile } from '#test-support/generators/diff-of-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { buildAnotherRequest } from '../domain/agent-requests.ts';
import { ChangesView } from '../index.ts';

const API = '/worktrees/api';
const SCREEN = '/worktrees/screen';
const HELP = '/worktrees/help';
const PROJECT = generateProject({
  type: 'feature',
  branch: 'dev-103-api',
  worktreePath: API,
  repositoryId: 'default',
  branches: [
    { branch: 'dev-103-screen', worktreePath: SCREEN, repositoryId: 'default', isAgentActive: false },
    { branch: 'dev-103-help', worktreePath: HELP, repositoryId: 'default', isAgentActive: false },
  ],
});
// Each letter is a commit, the last one first.
const commits = (hashes: string) => Array.from(hashes, (hash) => ({ hash, committedAt: '2026-01-05T10:00:00Z' }));
const BRANCHES = [
  generateProjectBranch({ worktreePath: API, name: 'dev-103-api', commits: commits('1') }),
  generateProjectBranch({ worktreePath: SCREEN, name: 'dev-103-screen', commits: commits('21'), stackedOn: API }),
  generateProjectBranch({ worktreePath: HELP, name: 'dev-103-help', commits: commits('321'), stackedOn: SCREEN }),
];
const OPEN_API = generateBranchPullRequest({ number: 201, title: 'The API', headRefName: 'dev-103-api', baseRefName: 'dev' });
const OPEN_SCREEN = generateBranchPullRequest({
  number: 204,
  title: 'The screen',
  headRefName: 'dev-103-screen',
  baseRefName: 'dev-103-api',
});
const OUTSIDE = generateBranchPullRequest({ number: 209, title: 'The app', headRefName: 'dev-103-app', baseRefName: 'dev-103-screen' });
const FILE = generateChangedFile({ path: 'archive.ts' });
const DIFF = generateDiffOfFile('@@ -1,2 +1,3 @@\n start();\n+check(cards);\n end();\n');

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}

// Mounts the tab on a stack of three branches: the API and its screen, which have a pull request, and the help.
async function drawChanges({
  pullRequests = [OPEN_API, OPEN_SCREEN],
  ...calls
}: Partial<InvokeApi> & { pullRequests?: BranchPullRequest[] } = {}) {
  const committed = { files: [FILE], commits: [generateBranchCommit({ files: [FILE] })], hasOlderCommits: false };
  const devaim = createFakeDevaim({
    fetchBranches: () => Promise.resolve(BRANCHES),
    countUncommittedFiles: () => Promise.resolve({ [HELP]: 2 }),
    fetchPullRequests: () => Promise.resolve([{ repositoryId: 'default', pullRequests }]),
    fetchChanges: () => Promise.resolve(generateBranchChanges({ committed })),
    fetchDiff: () => Promise.resolve(DIFF),
    sendToAgent: () => Promise.resolve(),
    ...calls,
  });
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  await app.mountScreen(ChangesView, { projectId: PROJECT.id, isShown: true });
  await settle();
  return {
    devaim,
    readPlaces: () => devaim.fetchChanges.mock.calls.map(([, place]) => place),
    writeProject: async (project: Project) => {
      app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [project]);
      await settle();
    },
  };
}

async function addComment(words: string): Promise<void> {
  await userEvent.click(within(screen.getByRole('group', { name: 'Changed files' })).getByTitle('archive.ts'));
  await settle();
  within(screen.getByRole('grid')).getByText('check(cards);').closest<HTMLElement>('[data-line]')?.focus();
  await nextTick();
  await userEvent.click(screen.getByRole('button', { name: 'Comment on this line' }));
  await userEvent.keyboard(`${words}{Control>}{Enter}{/Control}`);
  await settle();
}

const send = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name }));
  await settle();
};
const readCard = () => screen.getByRole('group', { name: 'Pull request' }).textContent.replaceAll(/\s+/g, ' ').trim();
const readDialog = () => screen.queryByRole('dialog', { name: /^Send/ })?.textContent.replaceAll(/\s+/g, ' ').trim() ?? null;

describe('the branches, in Changes', () => {
  it('show the one of the project first, then the one chosen, compared with the branch below it', async () => {
    const { readPlaces } = await drawChanges();
    const first = readCard();

    await pickBranch('#204');
    const second = readCard();
    await pickBranch('dev-103-help');

    expect({ first, second, third: readCard(), places: readPlaces() }).toEqual({
      first: '1 of 2 · base dev · #204 is stacked on itOpen on GitHub',
      second: '2 of 2 · base #201 · dev-103-help is stacked on itOpen on GitHub',
      third: 'No pull request yet · on top of #204Ask the agent to open the pull request',
      places: [
        { worktreePath: API },
        { worktreePath: SCREEN, stackedOn: { name: 'dev-103-api' } },
        { worktreePath: HELP, stackedOn: { name: 'dev-103-screen' } },
      ] satisfies ChangesPlace[],
    });
  });

  it('are read again as the dropdown opens, with their files not committed yet', async () => {
    const { devaim } = await drawChanges();
    const countReads = () =>
      [devaim.fetchBranches, devaim.fetchPullRequests, devaim.countUncommittedFiles].map(({ mock }) => mock.calls.length);
    const before = countReads();

    await userEvent.click(findBranchPicker());
    await settle();

    expect({ before, after: countReads() }).toEqual({ before: [1, 1, 0], after: [2, 2, 1] });
  });

  it('are in one list when the project is not on GitHub', async () => {
    await drawChanges({ fetchPullRequests: () => Promise.resolve([]) });

    await userEvent.click(findBranchPicker());

    expect({ tabs: screen.queryAllByRole('tab').length, lines: screen.getAllByRole('option').length }).toEqual({ tabs: 0, lines: 3 });
  });

  it('mark the dropdown while another one has comments to send', async () => {
    await drawChanges();
    await addComment('Name them.');
    const here = findBranchPicker().getAttribute('aria-label');

    await pickBranch('#204');

    expect({ here, elsewhere: findBranchPicker().getAttribute('aria-label') }).toEqual({
      here: 'Pull request or branch, #201 The API',
      elsewhere: 'Pull request or branch, #204 The screen, 1 other needs your attention',
    });
  });

  it('can be asked to the agent once more, on top of the stack', async () => {
    const { devaim } = await drawChanges();
    await userEvent.click(findBranchPicker());

    await send('+ Ask the agent for another pull request on top of #204');

    expect({
      sent: devaim.sendToAgent.mock.calls,
      said: screen.getByText('You asked the agent for another pull request.').tagName,
    }).toEqual({
      sent: [
        [
          PROJECT.id,
          buildAnotherRequest({ name: 'dev-103-screen', worktreePath: SCREEN, number: 204 }),
          { kind: 'another-pull-request', subject: 'dev-103-screen' },
        ],
      ],
      said: 'P',
    });
  });
});

describe('the comments on a branch', () => {
  it('go with an update of those stacked on it, once the user agrees', async () => {
    const { devaim } = await drawChanges();
    await addComment('Name them.');

    await send('Send 1 comment to the agent');
    const asked = { dialog: readDialog(), sent: devaim.sendToAgent.mock.calls.length };
    await send('Cancel');
    const cancelled = { dialog: readDialog(), sent: devaim.sendToAgent.mock.calls.length };
    await send('Send 1 comment to the agent');
    await send('Send and update 3 branches');

    const message = devaim.sendToAgent.mock.lastCall?.[1] ?? '';
    expect({ asked, cancelled, updates: message.split('\n').filter((line) => /^\d\. Merge/.test(line)), after: readDialog() }).toEqual({
      asked: { dialog: expect.stringContaining('#204 The screen') as string, sent: 0 },
      cancelled: { dialog: null, sent: 0 },
      updates: [
        `1. Merge \`dev-103-api\` into \`dev-103-screen\` (pull request #204), in the worktree ${SCREEN}.`,
        `2. Merge \`dev-103-screen\` into \`dev-103-help\`, in the worktree ${HELP}.`,
      ],
      after: null,
    });
  });

  it('go at once when nothing is stacked on it', async () => {
    const { devaim } = await drawChanges();
    await pickBranch('dev-103-help');
    await addComment('Name them.');

    await send('Send 1 comment to the agent');

    expect({ dialog: readDialog(), sent: devaim.sendToAgent.mock.calls.length }).toEqual({ dialog: null, sent: 1 });
  });
});

describe('a pull request outside the project, in Changes', () => {
  const pullRequests = [OPEN_API, OPEN_SCREEN, OUTSIDE];

  it('says that it is outside, and shows its files as GitHub has them', async () => {
    const { readPlaces } = await drawChanges({ pullRequests });
    await userEvent.click(findBranchPicker());
    const line = screen.getByRole('option', { name: /#209/ }).textContent.replaceAll(/\s+/g, ' ').trim();
    await userEvent.keyboard('{Escape}');

    await pickBranch('#209');
    const note = screen.getByText(/^This pull request is outside this project/).textContent;
    await userEvent.click(screen.getByRole('radio', { name: 'Uncommitted' }));

    expect({ line, note, place: readPlaces().at(-1), uncommitted: screen.getByText(/^There is no worktree here/).textContent }).toEqual({
      line: '#209 The app Outside this project',
      note: 'This pull request is outside this project: its branch has no worktree on this computer. Its files are those on GitHub.',
      place: {
        outside: { repositoryId: 'default', headHash: OUTSIDE.headHash },
        stackedOn: { name: 'dev-103-screen' },
      },
      uncommitted: 'There is no worktree here, so nothing can be uncommitted.',
    });
  });

  it('keeps what the user writes there once its branch has a worktree, then is one of the project', async () => {
    const { devaim, writeProject } = await drawChanges({ pullRequests });
    await pickBranch('#209');
    await addComment('Name them.');
    screen.getByText('Name them.').closest<HTMLElement>('[data-line]')?.focus();
    await userEvent.click(screen.getByRole('button', { name: /^Edit the comment/ }));
    await userEvent.keyboard(' All');
    const editor = document.activeElement;
    const app = { branch: OUTSIDE.headRefName, worktreePath: '/worktrees/app', repositoryId: 'default', isAgentActive: false };

    await writeProject({ ...PROJECT, branches: [...(PROJECT.branches ?? []), app] });
    const isKept = document.activeElement === editor;
    await userEvent.keyboard(' of them.{Control>}{Enter}{/Control}');
    await settle();
    await pickBranch('dev-103-help');
    await pickBranch('#209');
    await send('Send 1 comment to the agent');

    const [, message] = devaim.sendToAgent.mock.lastCall ?? [];
    expect({ isKept, isOutside: screen.queryByText(/outside this project/) !== null, message: message?.split('. ')[0] }).toEqual({
      isKept: true,
      isOutside: false,
      message: 'Address this review comment on the changes of `dev-103-app` (pull request #209), in the worktree /worktrees/app',
    });
    expect(message).toContain('Name them. All of them.');
  });

  it('gets the comments only once the user confirms that it is not part of their work', async () => {
    const { devaim } = await drawChanges({ pullRequests });
    await pickBranch('#209');
    await addComment('Name them.');

    await send('Send 1 comment to the agent');
    const asked = { dialog: readDialog(), sent: devaim.sendToAgent.mock.calls.length };
    await send('Cancel');
    const isKept = screen.queryByRole('button', { name: 'Send 1 comment to the agent' }) !== null;
    await send('Send 1 comment to the agent');
    await send('Send anyway');

    expect({ asked, isKept, sent: devaim.sendToAgent.mock.calls.map(([, message]) => message.split('. ')[0]) }).toEqual({
      asked: {
        dialog: expect.stringContaining('#209 is outside this project: it is not part of the work done here.') as string,
        sent: 0,
      },
      isKept: true,
      sent: [
        'Address this review comment on the changes of `dev-103-app` (pull request #209), which has no worktree on this computer: create one for it',
      ],
    });
  });
});
