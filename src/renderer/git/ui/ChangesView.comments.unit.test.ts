import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { BranchChanges, BranchCommit, ChangedFile, InvokeApi } from '#shared/contract';
import { pickBranch } from '#test-support/branch-picker.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { readDiffPath } from '#test-support/diff-path.ts';
import { generateBranchChanges, generateBranchCommit, generateProjectBranch } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateDiffOfFile } from '#test-support/generators/diff-of-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { ChangesView } from '../index.ts';

const OWN = '/worktrees/own';
const SIDE = '/worktrees/side';
const PROJECT = generateProject({
  branch: 'dev-1',
  worktreePath: OWN,
  branches: [{ branch: 'dev-1-side', worktreePath: SIDE, repositoryId: 'default', isAgentActive: false }],
});
const DRAFT = generateChangedFile({ path: 'draft.ts' });
const DONE = generateChangedFile({ path: 'done.ts', status: 'A' });
const COMMIT = generateBranchCommit({ shortHash: '3f2a1c9', subject: 'docs: the page', files: [DONE] });
const CHANGES = generateBranchChanges({
  uncommitted: [DRAFT],
  committed: { files: [DONE], commits: [COMMIT], hasOlderCommits: false },
});
const HUNKS = '@@ -1,2 +1,3 @@\n start();\n+check(cards);\n end();\n';
const DIFF = generateDiffOfFile(HUNKS);

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockReturnValue(undefined);
});

afterEach(() => {
  localStorage.clear();
});

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}

// Mounts the tab, shown, on a branch that has a file not committed yet and a commit, each with DIFF.
async function drawChanges(calls: Partial<InvokeApi> = {}) {
  const devaim = createFakeDevaim({
    fetchChanges: () => Promise.resolve(CHANGES),
    fetchDiff: () => Promise.resolve(DIFF),
    fetchBranches: () =>
      Promise.resolve([
        generateProjectBranch({ name: PROJECT.branch, worktreePath: OWN }),
        generateProjectBranch({ name: 'dev-1-side', worktreePath: SIDE }),
      ]),
    countUncommittedFiles: () => Promise.resolve({}),
    fetchPullRequests: () => Promise.resolve([]),
    sendToAgent: () => Promise.resolve(),
    ...calls,
  });
  const app = createScreenApp({ devaim });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [PROJECT]);
  const { host } = await app.mountScreen(ChangesView, { projectId: PROJECT.id, isShown: true });
  await settle();
  return { host, devaim };
}

const findFiles = () => within(screen.getByRole('group', { name: 'Changed files' }));
const findLine = (words: string) => within(screen.getByRole('grid')).getByText(words).closest<HTMLElement>('[data-line]');
const findSend = () => screen.queryByRole('button', { name: /^Send/ });
const readSend = () => findSend()?.textContent.trim() ?? null;
const listComments = () => screen.queryAllByRole('article').map((comment) => comment.getAttribute('aria-label'));

async function chooseFile(path: string): Promise<void> {
  await userEvent.click(findFiles().getByTitle(path));
  await settle();
}

async function chooseView(name: string): Promise<void> {
  await userEvent.click(screen.getByRole('radio', { name }));
  await settle();
}

async function write(words: string, line = 'check(cards);'): Promise<void> {
  findLine(line)?.focus();
  await userEvent.keyboard('{Enter}');
  if (words) await userEvent.keyboard(words);
}

async function add(words: string, line?: string): Promise<void> {
  await write(words, line);
  await userEvent.keyboard('{Control>}{Enter}{/Control}');
  await settle();
}

async function readAgain(): Promise<void> {
  screen.getByRole('button', { name: /^Refresh/ }).dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
}

// Each file of the list with the count of its comments, under the title of its group.
const listCounts = () =>
  findFiles()
    .queryAllByRole('tree')
    .map((list) => {
      const title = document.getElementById(list.getAttribute('aria-labelledby') ?? '')?.textContent ?? '';
      const files = within(list).getAllByRole('treeitem');
      return `${title}: ${files
        .map(
          (file) =>
            `${file.title} ${
              within(file)
                .queryByRole('img', { name: /comment/ })
                ?.getAttribute('aria-label') ?? '-'
            }`,
        )
        .join(', ')}`;
    });

describe('the comments for the agent', () => {
  it('keeps an unchanged comment-only Viewed mark when Whole branch omits the row', async () => {
    let changes = generateBranchChanges({ uncommitted: [DRAFT] });
    await drawChanges({ fetchChanges: () => Promise.resolve(changes) });
    await chooseView('Uncommitted');
    await chooseFile(DRAFT.path);
    await add('Retain a comment against this file.');
    const commit = generateBranchCommit({ files: [DRAFT] });
    changes = generateBranchChanges({ committed: { files: [DRAFT], commits: [commit], hasOlderCommits: false } });
    await readAgain();
    await chooseView('Uncommitted');
    const checkbox = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Viewed' });
    await vi.waitFor(() => {
      expect(findFiles().getByRole('tree', { name: /^Other files with comments/ })).toBeDefined();
      expect(checkbox().disabled).toBe(false);
    });
    await userEvent.click(checkbox());
    const saved = localStorage.getItem(`changesViewed:${PROJECT.id}`);
    expect(saved).not.toBeNull();

    await chooseView('Whole branch');

    expect(findFiles().queryByRole('tree', { name: /^Other files with comments/ })).toBeNull();
    expect(localStorage.getItem(`changesViewed:${PROJECT.id}`)).toBe(saved);
    await chooseView('Uncommitted');
    expect(checkbox().checked).toBe(true);
  });

  it('shows descendant comments on the folder when it is folded', async () => {
    const files = ['src/ui/row.vue', 'src/domain/rows.ts'].map((path) => generateChangedFile({ path }));
    await drawChanges({ fetchChanges: () => Promise.resolve(generateBranchChanges({ uncommitted: files })) });
    await chooseFile('src/ui/row.vue');
    await add('Name the row.');
    await chooseFile('src/domain/rows.ts');
    await add('Keep the order.');

    await userEvent.click(findFiles().getByRole('treeitem', { name: /^src / }));

    const folder = findFiles().getByRole('treeitem', { expanded: false });
    expect(within(folder).getByRole('img', { name: '2 comments' }).textContent.trim()).toBe('2');
  });

  it('keeps the open comment editor when the search hides its file', async () => {
    const { host } = await drawChanges();
    await chooseFile(DRAFT.path);
    await write('Keep these words.');
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox');

    const filter = screen.getByRole('searchbox', { name: 'Filter changed files' });
    await userEvent.type(filter, 'missing file');

    expect({
      path: readDiffPath(host),
      editor: screen.getByRole('textbox') === editor,
      words: editor.value,
      present: findFiles().queryByTitle(DRAFT.path),
      message: screen.getByText('No files match the filter.').textContent,
    }).toEqual({ path: DRAFT.path, editor: true, words: 'Keep these words.', present: null, message: 'No files match the filter.' });
  });

  it('go to it in one message, with the commit of one written in By commit, then leave the tab', async () => {
    const { host, devaim } = await drawChanges();
    const atFirst = readSend();
    await chooseFile('draft.ts');
    await add('Name them.');
    const onceOne = readSend();
    await chooseView('By commit');
    await userEvent.click(screen.getByRole('button', { name: /docs: the page/ }));
    await settle();
    await add('Say how many.', 'end();');
    const before = {
      send: readSend(),
      commit: screen.getByRole('button', { name: /docs: the page/ }).textContent,
      issues: await listAxeViolations(host),
    };

    await userEvent.click(findSend() as HTMLElement);
    await settle();

    const [projectId, message] = devaim.sendToAgent.mock.lastCall ?? [];
    expect({ atFirst, onceOne, before, projectId, calls: devaim.sendToAgent.mock.calls.length }).toEqual({
      atFirst: null,
      onceOne: 'Send 1 comment to the agent',
      before: { send: 'Send 2 comments to the agent', commit: expect.stringMatching(/· 1 comment$/) as string, issues: [] },
      projectId: PROJECT.id,
      calls: 1,
    });
    expect(message?.split('\n\n').slice(0, -1)).toEqual([
      expect.stringContaining('Address these 2 review comments on the changes of `dev-1`, in the worktree /worktrees/own.') as string,
      ...['1. draft.ts, line 2', '   > 1: start();\n   > 2: check(cards);\n   > 3: end();', '   Name them.'],
      ...[
        '2. done.ts, line 3, in the commit 3f2a1c9 (docs: the page)',
        '   > 1: start();\n   > 2: check(cards);\n   > 3: end();',
        '   Say how many.',
      ],
    ]);
    expect({
      send: readSend(),
      said: screen.getByText('2 comments sent to the agent.').role,
      comments: listComments(),
      kept: localStorage.getItem(`reviewComments:${PROJECT.id}`),
    }).toEqual({
      send: null,
      said: 'status',
      comments: [],
      kept: null,
    });
  });

  it('stay when the agent does not take them, with the reason', async () => {
    await drawChanges({ sendToAgent: () => Promise.reject(new Error('The agent is busy')) });
    await chooseFile('draft.ts');
    await add('Name them.');

    await userEvent.click(findSend() as HTMLElement);
    await settle();

    expect({ reason: screen.getByRole('alert').textContent, send: readSend(), comments: listComments() }).toEqual({
      reason: 'The agent is busy',
      send: 'Send 1 comment to the agent',
      comments: ['Your comment for the agent, line 2'],
    });
  });

  it('leave without the one still open, which the bar counts', async () => {
    const { host, devaim } = await drawChanges();
    await chooseFile('draft.ts');
    await add('Name them.');
    await write('And th', 'end();');
    // An editor without a word says nothing.
    await write('', 'start();');
    const open = host.querySelector('.open-comments')?.textContent;

    await userEvent.click(findSend() as HTMLElement);
    await settle();

    expect({
      open,
      hasOpen: devaim.sendToAgent.mock.lastCall?.[1].includes('And th'),
      left: screen.getAllByRole<HTMLTextAreaElement>('textbox').map((editor) => editor.value),
    }).toEqual({
      open: '1 comment still open',
      hasOpen: false,
      left: ['And th', ''],
    });
  });

  it('show in each view that has their line, and count in one file of each', async () => {
    await drawChanges();
    await chooseView('By commit');
    await userEvent.click(screen.getByRole('button', { name: /docs: the page/ }));
    await settle();
    await add('Say how many.');
    const inCommit = { counts: listCounts(), comments: listComments() };

    await chooseView('Whole branch');
    const inBranch = { counts: listCounts(), comments: listComments() };
    await chooseView('Uncommitted');

    const comment = 'Your comment for the agent, line 2 of 3f2a1c9';
    expect({ inCommit, inBranch, inUncommitted: listCounts() }).toEqual({
      inCommit: { counts: ['Files in 3f2a1c91: done.ts 1 comment'], comments: [comment] },
      inBranch: { counts: ['Not committed1: draft.ts -', 'Committed1: done.ts 1 comment'], comments: [comment] },
      inUncommitted: ['Not committed1: draft.ts -'],
    });
  });

  it('count in the commit they were written in, not in the others', async () => {
    const other = generateBranchCommit({ subject: 'feat: another one', authoredAt: '2026-01-06T10:00:00Z', files: [DONE] });
    const changes = generateBranchChanges({ committed: { files: [DONE], commits: [COMMIT, other], hasOlderCommits: false } });
    await drawChanges({ fetchChanges: () => Promise.resolve(changes) });
    await chooseView('By commit');
    await userEvent.click(screen.getByRole('button', { name: /docs: the page/ }));
    await settle();

    await add('One.');
    await add('Two.', 'end();');

    const commits = within(screen.getByRole('list', { name: /^Commits/ })).getAllByRole('button');
    expect(commits.map((commit) => /\d comments?/.exec(commit.textContent)?.[0])).toEqual(['2 comments', undefined]);
  });

  it('count on the new file when git lists its path twice, deleted and new', async () => {
    const files = [
      generateChangedFile({ path: 'draft.ts', status: 'D' }),
      generateChangedFile({ path: 'draft.ts', status: 'U', isUntracked: true }),
    ];
    await drawChanges({ fetchChanges: () => Promise.resolve(generateBranchChanges({ uncommitted: files })) });
    await userEvent.click(findFiles().getAllByTitle('draft.ts')[1] as HTMLElement);
    await settle();

    await add('Name them.');

    expect(listCounts()).toEqual(['Not committed2: draft.ts -, draft.ts 1 comment']);
  });

  it('stay with the branch they are on', async () => {
    const { devaim } = await drawChanges();
    await chooseFile('draft.ts');
    await add('Name them.');

    await pickBranch('dev-1-side');
    const inSide = { counts: listCounts(), send: readSend() };
    await chooseFile('draft.ts');
    await add('In the other one.');
    await userEvent.click(findSend() as HTMLElement);
    await settle();
    const message = devaim.sendToAgent.mock.lastCall?.[1].split('. ')[0];
    await pickBranch('dev-1');

    expect({
      inSide,
      message,
      inOwn: { counts: listCounts()[0], send: readSend(), said: screen.queryByText(/sent to the agent/) },
    }).toEqual({
      inSide: { counts: ['Not committed1: draft.ts -', 'Committed1: done.ts -'], send: null },
      message: 'Address this review comment on the changes of `dev-1-side`, in the worktree /worktrees/side',
      inOwn: { counts: 'Not committed1: draft.ts 1 comment', send: 'Send 1 comment to the agent', said: null },
    });
  });

  it('are not offered again when the user opened one during the send and changed nothing', async () => {
    let answer = () => {};
    const sent = new Promise<void>((resolve) => (answer = resolve));
    await drawChanges({ sendToAgent: () => sent });
    await chooseFile('draft.ts');
    await add('Name them.');
    await userEvent.click(findSend() as HTMLElement);
    await userEvent.click(screen.getByRole('button', { name: /^Edit/ }));
    await userEvent.keyboard('{Escape}');

    answer();
    await settle();

    expect({ send: readSend(), comments: listComments() }).toEqual({ send: null, comments: [] });
  });

  it('say when one is kept or deleted, again and again', async () => {
    const { host } = await drawChanges();
    await chooseFile('draft.ts');
    const findSaid = () => host.querySelector('.file-diff > [role="status"]');
    const atFirst = findSaid()?.textContent;
    await add('One.');
    const [region, words] = [findSaid(), findSaid()?.firstChild];
    const onceSaved = region?.textContent;
    await add('Two.');
    const isSaidAgain = findSaid() === region && findSaid()?.firstChild !== words;

    await userEvent.click(screen.getAllByRole('button', { name: /^Delete/ })[0] as HTMLElement);

    expect({ atFirst, onceSaved, isSaidAgain, onceDeleted: findSaid()?.textContent }).toEqual({
      atFirst: '',
      onceSaved: 'Comment saved.',
      isSaidAgain: true,
      onceDeleted: 'Comment deleted.',
    });
  });
});

// The commit of CHANGES and the one after it, as one.
const SQUASHED = generateBranchCommit({ authoredAt: '2026-01-04T10:00:00Z', subject: 'feat: all at once', files: [DONE] });
const withCommits = (files: ChangedFile[], ...commits: BranchCommit[]) =>
  generateBranchChanges({ uncommitted: [DRAFT], committed: { files, commits, hasOlderCommits: false } });

describe('a comment being written', () => {
  const answerThen = (next: BranchChanges, nextHunks: string) => ({
    fetchChanges: vi.fn().mockResolvedValueOnce(CHANGES).mockResolvedValue(next),
    fetchDiff: vi.fn().mockResolvedValueOnce(DIFF).mockResolvedValue(generateDiffOfFile(nextHunks)),
  });

  it.each([
    {
      what: 'commits the file',
      next: generateBranchChanges({ committed: { files: [DONE, { ...DRAFT }], commits: [COMMIT], hasOlderCommits: false } }),
      nextDiff: `@@ -0,0 +1 @@\n+first();\n${HUNKS.slice(HUNKS.indexOf('\n') + 1)}`,
      counts: ['Committed2: done.ts -, draft.ts 1 comment'],
      hasGone: false,
    },
    {
      what: 'drops the change of the file',
      next: generateBranchChanges({ committed: CHANGES.committed }),
      nextDiff: '',
      counts: ['Committed1: done.ts -', 'Other files with comments1: draft.ts 1 comment'],
      hasGone: true,
    },
    {
      what: 'renames the file',
      next: generateBranchChanges({
        uncommitted: [generateChangedFile({ path: 'renamed.ts', status: 'R', previousPath: 'draft.ts' })],
        committed: CHANGES.committed,
      }),
      nextDiff: `rename from draft.ts\nrename to renamed.ts\n${HUNKS}`,
      counts: ['Not committed1: renamed.ts 1 comment', 'Committed1: done.ts -'],
      hasGone: false,
      path: 'renamed.ts',
    },
    {
      what: 'drops the change of the file, and changes another one',
      next: generateBranchChanges({ uncommitted: [generateChangedFile({ path: 'new.ts' })], committed: CHANGES.committed }),
      nextDiff: '',
      counts: ['Not committed1: new.ts -', 'Committed1: done.ts -', 'Other files with comments1: draft.ts 1 comment'],
      hasGone: true,
    },
  ])('stays in its editor, with the focus, when the agent $what', async ({ next, nextDiff, counts, hasGone, path = 'draft.ts' }) => {
    const { host } = await drawChanges(answerThen(next, nextDiff));
    await chooseFile('draft.ts');
    await write('Name th');
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox');

    await readAgain();
    await settle();

    expect({
      isSame: screen.getByRole('textbox') === editor,
      hasFocus: document.activeElement === editor,
      words: editor.value,
      counts: listCounts(),
      hasGone: screen.queryByText(/On the line as it was/) !== null,
      path: readDiffPath(host),
    }).toEqual({ isSame: true, hasFocus: true, words: 'Name th', counts, hasGone, path });
  });

  // Each state is one more thing that the agent did. The line of the comment is gone from the second one on.
  const renamed = generateChangedFile({ path: 'renamed.ts', status: 'R', previousPath: 'draft.ts' });
  const committedDraft = { files: [DONE, { ...DRAFT }], commits: [COMMIT], hasOlderCommits: false };
  it.each([
    {
      what: 'commits the file, then goes on in it',
      view: 'Whole branch',
      states: [
        generateBranchChanges({ committed: committedDraft }),
        generateBranchChanges({ uncommitted: [DRAFT], committed: committedDraft }),
      ],
    },
    {
      what: 'renames the file, then commits it',
      view: 'Uncommitted',
      states: [
        generateBranchChanges({ uncommitted: [renamed], committed: CHANGES.committed }),
        generateBranchChanges({ committed: committedDraft }),
      ],
    },
    {
      what: 'commits the file, then undoes that',
      view: 'Whole branch',
      states: [generateBranchChanges({ committed: committedDraft }), CHANGES],
    },
  ])('takes a key after each thing the agent does, when it $what, in $view', async ({ view, states }) => {
    const fetchChanges = vi.fn().mockResolvedValueOnce(CHANGES);
    for (const state of states) fetchChanges.mockResolvedValueOnce(state);
    const diffs = vi.fn().mockResolvedValueOnce(DIFF).mockResolvedValue(generateDiffOfFile('@@ -1 +1 @@\n-start();\n+other();\n'));
    await drawChanges({ fetchChanges, fetchDiff: diffs });
    await chooseView(view);
    await chooseFile('draft.ts');
    await write('N');
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox');

    for (let step = 0; step < states.length; step += 1) {
      await readAgain();
      await settle();
      await userEvent.keyboard('o');
    }

    expect({ isSame: screen.queryByRole('textbox') === editor, words: editor.value }).toEqual({ isSame: true, words: 'Noo' });
  });

  it('is under its line once saved, on the new name of a file that the agent renamed and committed', async () => {
    const added = generateChangedFile({ path: 'draft.ts', status: 'U', isUntracked: true });
    const moved = generateChangedFile({ path: 'moved.ts', status: 'R', previousPath: 'draft.ts' });
    const { devaim } = await drawChanges({
      fetchChanges: vi
        .fn()
        .mockResolvedValueOnce(generateBranchChanges({ uncommitted: [added] }))
        .mockResolvedValueOnce(generateBranchChanges({ uncommitted: [moved] }))
        .mockResolvedValue(generateBranchChanges({ committed: { ...committedDraft, files: [{ ...DONE, path: 'moved.ts' }] } })),
    });
    await chooseView('Whole branch');
    await chooseFile('draft.ts');
    await write('Name');
    await readAgain();
    await userEvent.keyboard(' it');
    await readAgain();
    await settle();

    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    await userEvent.click(findSend() as HTMLElement);

    expect({ counts: listCounts(), message: devaim.sendToAgent.mock.lastCall?.[1].split('\n\n')[1] }).toEqual({
      counts: ['Committed1: moved.ts -'],
      message: '1. moved.ts, line 2',
    });
  });

  it('stays in the view where the user opened it again, when the agent commits the file', async () => {
    const both = generateBranchChanges({ uncommitted: [DRAFT], committed: committedDraft });
    const fetchChanges = vi
      .fn()
      .mockResolvedValueOnce(both)
      .mockResolvedValue(generateBranchChanges({ committed: committedDraft }));
    await drawChanges({ fetchChanges });
    await userEvent.click(findFiles().getAllByTitle('draft.ts')[1] as HTMLElement);
    await settle();
    await add('Name them.');
    await chooseView('Uncommitted');
    await chooseFile('draft.ts');
    await userEvent.click(screen.getByRole('button', { name: /^Edit/ }));
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox');

    await readAgain();
    await settle();
    await userEvent.keyboard(' All.');
    const words = editor.value;
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    await chooseView('Whole branch');

    expect({ words, isStillOpen: editor.isConnected, counts: listCounts() }).toEqual({
      words: 'Name them. All.',
      isStillOpen: false,
      counts: ['Committed2: done.ts -, draft.ts 1 comment'],
    });
  });

  it('stays in its editor, with the focus, in Uncommitted, when the agent commits the file', async () => {
    const next = generateBranchChanges({ committed: { files: [DONE, { ...DRAFT }], commits: [COMMIT], hasOlderCommits: false } });
    const { host } = await drawChanges(answerThen(next, ''));
    await chooseView('Uncommitted');
    await chooseFile('draft.ts');
    await write('Name th');
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox');

    await readAgain();
    await settle();
    await userEvent.keyboard('em');

    expect({
      isSame: screen.getByRole('textbox') === editor,
      words: editor.value,
      path: readDiffPath(host),
      counts: listCounts(),
    }).toEqual({ isSame: true, words: 'Name them', path: 'draft.ts', counts: ['Other files with comments1: draft.ts 1 comment'] });
  });

  it.each([
    {
      what: 'squashes the commit',
      next: withCommits([DONE], SQUASHED),
      expected: { path: 'done.ts · 3f2a1c9', files: ['done.ts'], title: 'Your comment for the agent · line 2 of 3f2a1c9' },
    },
    {
      what: 'amends the commit',
      next: withCommits([DONE], { ...generateBranchCommit({ shortHash: '7909fec', files: [DONE] }), subject: COMMIT.subject }),
      expected: { path: 'done.ts · 7909fec', files: ['done.ts'], title: 'Your comment for the agent · line 2 of 7909fec' },
    },
    {
      what: 'amends the commit, which no longer has the file',
      next: withCommits([DRAFT], { ...generateBranchCommit({ shortHash: '7909fec', files: [DRAFT] }), subject: COMMIT.subject }),
      expected: { path: 'done.ts · 7909fec', files: ['draft.ts', 'done.ts'], title: 'Your comment for the agent · line 2 of 7909fec' },
    },
  ])('stays in its editor, with the focus, in By commit, when the agent $what', async ({ next, expected }) => {
    const { host } = await drawChanges(answerThen(next, HUNKS));
    await chooseView('By commit');
    await userEvent.click(screen.getByRole('button', { name: /docs: the page/ }));
    await settle();
    await write('Say h');
    const editor = screen.getByRole<HTMLTextAreaElement>('textbox');

    await readAgain();
    await settle();
    await userEvent.keyboard('ow');

    expect({
      isSame: screen.getByRole('textbox') === editor,
      words: editor.value,
      path: readDiffPath(host),
      files: findFiles()
        .getAllByRole('treeitem')
        .map((file) => file.title),
      title: editor.labels[0]?.textContent,
    }).toEqual({ isSame: true, words: 'Say how', ...expected });
  });

  it('stays on screen when the agent adds a file before the one that a commit shows first', async () => {
    const amended = { ...COMMIT, files: [generateChangedFile({ path: 'about.ts' }), { ...DONE }] };
    const next = generateBranchChanges({ committed: { files: amended.files, commits: [amended], hasOlderCommits: false } });
    const { host } = await drawChanges(answerThen(next, HUNKS));
    await chooseView('By commit');
    await userEvent.click(screen.getByRole('button', { name: /docs: the page/ }));
    await settle();
    await write('Say h');

    await readAgain();

    expect({
      path: readDiffPath(host),
      hasFocus: document.activeElement === screen.getByRole('textbox'),
    }).toEqual({
      path: 'done.ts · 3f2a1c9',
      hasFocus: true,
    });
  });

  it('is there again when the user comes back to its file, and without the focus', async () => {
    await drawChanges();
    await chooseFile('draft.ts');
    await write('Name th');
    await chooseFile('done.ts');
    const elsewhere = screen.queryAllByRole<HTMLTextAreaElement>('textbox').length;

    await chooseFile('draft.ts');

    const [editor] = screen.getAllByRole<HTMLTextAreaElement>('textbox');
    // The two files have the same lines, but a comment belongs to its file.
    expect({ elsewhere, words: editor?.value, hasFocus: document.activeElement === editor }).toEqual({
      elsewhere: 0,
      words: 'Name th',
      hasFocus: false,
    });
  });

  it('does not show while the diff of its file is read', async () => {
    const { host } = await drawChanges({
      fetchDiff: vi
        .fn()
        .mockResolvedValueOnce(DIFF)
        .mockReturnValue(new Promise(() => {})),
    });
    await chooseFile('draft.ts');
    await write('Name th');
    await chooseFile('done.ts');

    await chooseFile('draft.ts');

    expect({ editors: screen.queryAllByRole('textbox').length, path: readDiffPath(host) }).toEqual({
      editors: 0,
      path: 'draft.ts',
    });
  });
});

describe('the diff of a file that nothing changes any more', () => {
  it('says so under its comments, and leaves the keyboard on the diff once they are deleted', async () => {
    const calls = {
      fetchChanges: vi.fn().mockResolvedValueOnce(CHANGES).mockResolvedValue(generateBranchChanges()),
      fetchDiff: vi.fn().mockResolvedValueOnce(DIFF).mockResolvedValue(generateDiffOfFile('')),
    };
    const { host } = await drawChanges(calls);
    await chooseFile('draft.ts');
    await add('Name them.');
    await readAgain();
    const shown = {
      hasNoLine: screen.queryByText('No line to show.') !== null,
      comments: listComments(),
      letter: host.querySelector('.file-status'),
    };

    await userEvent.click(screen.getByRole('button', { name: /^Delete/ }));
    await settle();

    expect({ shown, counts: listCounts(), hasFocus: document.activeElement === host.querySelector('.file-diff') }).toEqual({
      shown: { hasNoLine: true, comments: ['Your comment for the agent, line 2'], letter: null },
      counts: [],
      hasFocus: true,
    });
  });
});
