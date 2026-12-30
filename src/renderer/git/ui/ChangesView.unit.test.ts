import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import { buildCodeColors } from '#renderer/shared/widgets/code/code-colors.ts';
import { DEVAIM_LIGHT } from '#shared/code-viewer-themes/devaim-themes.ts';
import type { BranchChanges, ChangedFile, ChangesPlace, InvokeApi, Project } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { pickBranch } from '#test-support/branch-picker.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { readDiffPath } from '#test-support/diff-path.ts';
import { generateBranchChanges, generateBranchCommit } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateDiffOfFile } from '#test-support/generators/diff-of-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { ChangesView } from '../index.ts';

const MINUTE_MS = 60 * 1000;
const OWN = '/worktrees/own';
const SIDE = '/worktrees/side';
const PROJECT = generateProject({ branch: 'dev-1', worktreePath: OWN, branches: [] });
const WITH_SIDE: Project = {
  ...PROJECT,
  branches: [{ branch: 'dev-1-side', worktreePath: SIDE, repositoryId: 'default', isAgentActive: false }],
};
const FILES = ['one.ts', 'two.ts', 'three.ts', 'four.ts'].map((path) => generateChangedFile({ path }));
const listed = (files: ChangedFile[]) => generateBranchChanges({ uncommitted: files });
const HUNKS = 'diff --git a/one.ts b/one.ts\n@@ -1 +1 @@\n-old\n+new\n';
const DIFF = generateDiffOfFile(HUNKS);

// Mounts the tab, shown, on a main process that answers FILES, each with DIFF, or the calls given.
async function drawChanges({
  calls = {},
  project = PROJECT,
  language = 'en',
}: { calls?: Partial<InvokeApi>; project?: Project; language?: Language } = {}) {
  const devaim = createFakeDevaim({
    fetchChanges: () => Promise.resolve(listed(FILES)),
    fetchDiff: () => Promise.resolve(DIFF),
    fetchBranches: () => Promise.resolve([]),
    countUncommittedFiles: () => Promise.resolve({}),
    fetchPullRequests: () => Promise.resolve([]),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [project]);
  const { host, mounted } = await app.mountScreen(ChangesView, { projectId: PROJECT.id, isShown: true });
  await settle();
  return { host, devaim, mounted };
}

// Lets what was answered reach the screen, and the focus move.
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  await nextTick();
}

// Has the tab read the files again, as it does every 5 seconds, without a click that would move the focus.
async function readAgain(): Promise<void> {
  findRefresh().dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
}

const findRefresh = () => screen.getByRole('button', { name: /^Refresh/ });
const findList = () => within(screen.getByRole('group', { name: 'Changed files' }));
const findFile = (path: string) => findList().getByTitle(path);
const findDiff = () => screen.getByRole('grid');
const findLine = () => within(findDiff()).getAllByRole('row')[1] as HTMLElement;
const findViewed = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Viewed' });
const readProgress = () => screen.getByRole('progressbar', { name: 'Review progress' }).getAttribute('aria-valuetext');

async function openForReview(path: string): Promise<void> {
  await userEvent.click(findFile(path));
  await vi.waitFor(() => {
    expect(findViewed().disabled).toBe(false);
  });
}

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

describe('ChangesView', () => {
  it('folds folders in both Git file groups', async () => {
    const draft = generateChangedFile({ path: 'src/draft.ts' });
    const done = generateChangedFile({ path: 'docs/done.md' });
    const changes = generateBranchChanges({
      uncommitted: [draft],
      committed: { files: [done], commits: [], hasOlderCommits: false },
    });
    await drawChanges({ calls: { fetchChanges: () => Promise.resolve(changes) } });

    await userEvent.click(screen.getByRole('button', { name: 'Collapse all folders' }));

    expect(
      findList()
        .getAllByRole('treeitem', { expanded: false })
        .map((row) => row.getAttribute('title')),
    ).toEqual(['src', 'docs']);
    expect([findList().queryByTitle(draft.path), findList().queryByTitle(done.path)]).toEqual([null, null]);
  });

  it('exposes a visible filter label and distinguishes files with the same basename', async () => {
    const files = ['tests/setup.ts', 'src/setup.ts'].map((path) => generateChangedFile({ path }));
    await drawChanges({ calls: { fetchChanges: () => Promise.resolve(listed(files)) } });

    expect(screen.getByText('Filter changed files').tagName).toBe('LABEL');
    expect(screen.getByRole('searchbox', { name: 'Filter changed files' })).toBeDefined();
    expect(findList().getByRole('treeitem', { name: 'Modified tests/setup.ts' })).toBe(findFile('tests/setup.ts'));
    expect(findList().getByRole('treeitem', { name: 'Modified src/setup.ts' })).toBe(findFile('src/setup.ts'));
  });

  it('updates viewed files and folders, with progress based on matches rather than folds', async () => {
    const files = ['src/a.ts', 'src/b.ts', 'readme.md'].map((path) => generateChangedFile({ path }));
    await drawChanges({ calls: { fetchChanges: () => Promise.resolve(listed(files)) } });
    await openForReview('src/a.ts');
    await userEvent.click(findViewed());
    const first = readProgress();
    const oneViewed = within(findFile('src/a.ts')).getByRole('img', { name: 'Viewed' }).getAttribute('aria-label');
    const folder = findList().getByRole('treeitem', { name: /^src / });
    const someViewed = within(folder).queryByRole('img', { name: 'All files viewed' });
    await openForReview('src/b.ts');
    await userEvent.click(findViewed());
    const allViewed = within(folder).getByRole('img', { name: 'All files viewed' }).getAttribute('aria-label');
    await userEvent.click(folder);
    const folded = readProgress();

    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter changed files' }), 'src/');
    const filtered = readProgress();
    await userEvent.click(findViewed());

    expect({ first, oneViewed, someViewed, allViewed, folded, filtered, unmarked: readProgress() }).toEqual({
      first: '1 / 3 viewed',
      oneViewed: 'Viewed',
      someViewed: null,
      allViewed: 'All files viewed',
      folded: '2 / 3 viewed',
      filtered: '2 / 2 viewed',
      unmarked: '1 / 2 viewed',
    });
  });

  it('remembers the viewed patch when reopening the project', async () => {
    const { mounted } = await drawChanges();
    await openForReview('one.ts');
    await userEvent.click(findViewed());
    mounted.unmount();
    await nextTick();
    await drawChanges();

    await openForReview('one.ts');

    expect({ checked: findViewed().checked, progress: readProgress() }).toEqual({ checked: true, progress: '1 / 4 viewed' });
  });

  it('navigates a compressed folder by keyboard and keeps the selected diff when the tree is folded', async () => {
    const files = ['src/feature/z.ts', 'readme.md', 'src/feature/a.ts'].map((path) => generateChangedFile({ path }));
    const { host } = await drawChanges({ calls: { fetchChanges: () => Promise.resolve(listed(files)) } });
    const folder = findList().getByRole('treeitem', { name: /^src\/feature / });
    folder.focus();

    await userEvent.keyboard('{ArrowRight}{Enter}');
    await settle();
    const selected = findList().getByRole('treeitem', { current: true });
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');

    expect({
      file: selected.getAttribute('title'),
      folderState: folder.getAttribute('aria-expanded'),
      focus: document.activeElement,
      visible: findList().queryByTitle('src/feature/a.ts'),
      diff: readDiffPath(host),
      issues: await listAxeViolations(host),
    }).toEqual({ file: 'src/feature/a.ts', folderState: 'false', focus: folder, visible: null, diff: 'src/feature/a.ts', issues: [] });
  });

  it('folds all groups and switches to the original path order in Flat', async () => {
    const paths = ['src/z.ts', 'lib/c.ts', 'root.ts', 'src/a.ts'];
    const files = paths.map((path) => generateChangedFile({ path }));
    await drawChanges({ calls: { fetchChanges: () => Promise.resolve(listed(files)) } });

    await userEvent.click(screen.getByRole('button', { name: 'Collapse all folders' }));
    const folded = findList()
      .getAllByRole('treeitem')
      .map((row) => row.getAttribute('title'));
    await userEvent.click(screen.getByRole('button', { name: 'Expand all folders' }));
    const expanded = findList()
      .getAllByRole('treeitem')
      .map((row) => row.getAttribute('title'));
    await userEvent.click(screen.getByRole('button', { name: 'Show flat file list' }));

    expect({
      folded,
      expanded,
      flat: findList()
        .getAllByRole('button')
        .map((row) => row.textContent),
    }).toEqual({
      folded: ['lib', 'src', 'root.ts'],
      expanded: ['lib', 'lib/c.ts', 'src', 'src/a.ts', 'src/z.ts', 'root.ts'],
      flat: paths.map((path) => `M${path}`),
    });
  });

  it('reveals search matches, keeps the query in Flat, and restores the original folds on clear', async () => {
    const files = ['src/feature/z.ts', 'readme.md', 'src/feature/a.ts'].map((path) => generateChangedFile({ path }));
    await drawChanges({ calls: { fetchChanges: () => Promise.resolve(listed(files)) } });
    await userEvent.click(findList().getByRole('treeitem', { name: /^src\/feature / }));
    const filter = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Filter changed files' });

    await userEvent.type(filter, 'FEATURE/Z');
    const inTree = findList()
      .getAllByRole('treeitem')
      .map((row) => row.getAttribute('title'));
    await userEvent.click(screen.getByRole('button', { name: 'Show flat file list' }));
    const inFlat = findList().getByRole('button').textContent;
    await userEvent.click(screen.getByRole('button', { name: 'Show file tree' }));
    await userEvent.clear(filter);

    expect({
      inTree,
      inFlat,
      afterClear: findList()
        .getAllByRole('treeitem')
        .map((row) => row.getAttribute('title')),
      expanded: findList()
        .getByRole('treeitem', { name: /^src\/feature / })
        .getAttribute('aria-expanded'),
    }).toEqual({
      inTree: ['src/feature', 'src/feature/z.ts'],
      inFlat: 'Msrc/feature/z.ts',
      afterClear: ['src/feature', 'readme.md'],
      expanded: 'false',
    });
  });

  it('has no accessibility issue, with the files, a diff and two errors', async () => {
    const reads = vi.fn().mockResolvedValueOnce(listed(FILES)).mockRejectedValue(new Error('fatal: not a git repository'));
    const { host } = await drawChanges({
      calls: { fetchChanges: reads, fetchDiff: () => Promise.reject(new Error('EACCES')) },
      project: WITH_SIDE,
    });
    await userEvent.click(findFile('one.ts'));
    await readAgain();

    expect({ alerts: screen.getAllByRole('alert').map((alert) => alert.textContent), issues: await listAxeViolations(host) }).toEqual({
      alerts: ['fatal: not a git repository', 'EACCES'],
      issues: [],
    });
  });

  it('chooses no view and lists nothing until the changes are read, nor when they cannot be, and shows no branch when there is no choice', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const reads = answerWhenTold<[string, ChangesPlace?], BranchChanges>();
    await drawChanges({ calls: { fetchChanges: reads.call } });
    const readState = () => ({
      views: screen.getAllByRole<HTMLInputElement>('radio').map((radio) => radio.checked),
      files: findList().queryAllByRole('treeitem').length,
      message: screen.queryByText(/Choose|clean|nothing/),
      hasPicker: screen.queryByRole('button', { name: /^Pull request or branch/ }) !== null,
    });

    const whileRead = readState();
    vi.advanceTimersByTime(MINUTE_MS);
    reads.answers[0]?.reject(new Error('fatal'));
    await settle();

    const empty = { views: [false, false, false], files: 0, message: null, hasPicker: false };
    expect({ whileRead, onceFailed: readState() }).toEqual({ whileRead: empty, onceFailed: empty });
  });

  it('shows the files of the branch picked', async () => {
    const side = generateChangedFile({ path: 'side.ts' });
    const { devaim } = await drawChanges({
      calls: { fetchChanges: (_, place) => Promise.resolve(listed(place?.worktreePath === SIDE ? [side] : FILES)) },
      project: WITH_SIDE,
    });

    await pickBranch('dev-1-side');
    await settle();
    await userEvent.click(findFile('side.ts'));

    expect({
      files: findList()
        .getAllByRole('treeitem')
        .map((button) => button.title),
      diffCalls: devaim.fetchDiff.mock.calls,
    }).toEqual({ files: ['side.ts'], diffCalls: [[PROJECT.id, side, { kind: 'uncommitted' }, { worktreePath: SIDE }]] });
  });

  it('says that it reads, and tells the files are busy, while the user waits for them, then when they were read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const reads = answerWhenTold<[string, ChangesPlace?], BranchChanges>();
    const { host } = await drawChanges({ calls: { fetchChanges: reads.call } });
    const readState = () => ({
      refresh: findRefresh().getAttribute('aria-label'),
      isRefreshDisabled: findRefresh().getAttribute('aria-disabled'),
      isBusy: host.querySelector('.changes-body')?.getAttribute('aria-busy'),
    });

    const first = readState();
    vi.advanceTimersByTime(MINUTE_MS);
    reads.answers[0]?.resolve(listed(FILES));
    await settle();
    const onceRead = readState();
    await userEvent.click(findRefresh());
    await settle();

    const waiting = { refresh: 'Refresh, Reading…', isRefreshDisabled: 'true', isBusy: 'true' };
    expect({ first, onceRead, onRefresh: readState() }).toEqual({
      first: waiting,
      onceRead: { refresh: 'Refresh, just now', isRefreshDisabled: null, isBusy: null },
      onRefresh: waiting,
    });
  });

  it.each([
    { read: 'the files', calls: { fetchChanges: () => Promise.reject(new Error('fatal')) } },
    { read: 'the diff', calls: { fetchDiff: () => Promise.reject(new Error('fatal')) } },
  ])('draws the reason why $read cannot be read anew when it is to be said again', async ({ read, calls }) => {
    await drawChanges({ calls });
    if (read === 'the diff') await userEvent.click(findFile('one.ts'));
    await settle();
    const alert = screen.getByRole('alert');

    await readAgain();

    expect({ isDrawnAnew: screen.getByRole('alert') !== alert, text: screen.getByRole('alert').textContent }).toEqual({
      isDrawnAnew: true,
      text: 'fatal',
    });
  });

  it('tells only one file as chosen when its path is listed twice', async () => {
    const path = 'moved.ts';
    const files = [generateChangedFile({ path, status: 'D' }), generateChangedFile({ path, status: 'U', isUntracked: true })];
    await drawChanges({ calls: { fetchChanges: () => Promise.resolve(listed(files)) } });

    await userEvent.click(screen.getByRole('treeitem', { name: /New/ }));
    await settle();

    const describeFile = (button: HTMLElement) => ({
      isCurrent: button.getAttribute('aria-current'),
      isColored: button.classList.contains('is-selected'),
    });
    expect(findList().getAllByTitle(path).map(describeFile)).toEqual([
      { isCurrent: null, isColored: false },
      { isCurrent: 'true', isColored: true },
    ]);
  });

  it('starts on the first line of the diff with the Tab key when another file is chosen', async () => {
    await drawChanges();
    await userEvent.click(findFile('one.ts'));
    await settle();
    findLine().focus();

    await userEvent.click(findFile('two.ts'));
    await settle();

    expect(
      within(findDiff())
        .getAllByRole('row')
        .findIndex((row) => row.tabIndex === 0),
    ).toBe(0);
  });

  it('takes the theme that the user chose for the code, as soon as they do', async () => {
    const { devaim } = await drawChanges();
    await userEvent.click(findFile('one.ts'));
    const grid = await screen.findByRole('grid');
    const readBackground = () => grid.style.getPropertyValue('--code-background');
    const inLightWindow = readBackground();
    devaim.emit('settingsUpdated', generateSettings({ codeViewerThemeId: 'nord' }));
    await nextTick();
    const inNord = readBackground();

    devaim.emit('settingsUpdated', generateSettings({ codeViewerThemeId: 'solarized-light' }));
    await nextTick();

    expect({ inLightWindow, inNord, inSolarized: readBackground(), isSameGrid: grid.isConnected }).toEqual({
      inLightWindow: buildCodeColors(DEVAIM_LIGHT)['--code-background'],
      inNord: 'rgb(46, 52, 64)',
      inSolarized: 'rgb(253, 246, 227)',
      isSameGrid: true,
    });
  });

  it('starts the diff at its top when another file is chosen, and keeps the scroll when the same one changes', async () => {
    const diffs = vi
      .fn()
      .mockResolvedValueOnce(DIFF)
      .mockResolvedValue(generateDiffOfFile(`${HUNKS}+another\n`));
    await drawChanges({ calls: { fetchDiff: diffs } });
    await userEvent.click(findFile('one.ts'));
    await settle();
    findDiff().scrollTop = 200;
    findDiff().scrollLeft = 50;

    await readAgain();
    const onceReadAgain = [findDiff().scrollTop, findDiff().scrollLeft];
    await userEvent.click(findFile('two.ts'));
    await settle();

    expect({ onceReadAgain, onceChosen: [findDiff().scrollTop, findDiff().scrollLeft] }).toEqual({
      onceReadAgain: [200, 50],
      onceChosen: [0, 0],
    });
  });
});

// What a screen reader says of a button: its text, with the words of its marks.
function readWords(button: HTMLElement): string {
  const copy = button.cloneNode(true) as HTMLElement;
  for (const mark of copy.querySelectorAll('[role="img"]')) mark.replaceWith(` ${mark.getAttribute('aria-label') ?? ''} `);
  return copy.textContent.replace(/\s+/g, ' ').trim();
}

describe('the views of the changes', () => {
  const draft = generateChangedFile({ path: 'draft.ts', lines: { added: 3, removed: 1 } });
  const done = generateChangedFile({ path: 'done.ts', status: 'A', lines: { added: 19, removed: 0 } });
  const logo = generateChangedFile({ path: 'logo.png' });
  const now = new Date().toISOString();
  const first = generateBranchCommit({ shortHash: 'a41d0e2', subject: 'feat: archive', authoredAt: now, files: [logo] });
  const second = generateBranchCommit({
    shortHash: '3f2a1c9',
    subject: 'docs: the page',
    author: 'Lea',
    authoredAt: now,
    files: [done, logo],
  });
  const changes = generateBranchChanges({
    uncommitted: [draft],
    committed: { files: [done, logo], commits: [first, second], hasOlderCommits: false },
  });
  const drawBranch = (answer: BranchChanges = changes, language: Language = 'en') =>
    drawChanges({ calls: { fetchChanges: () => Promise.resolve(answer) }, language });

  // Each group of files as its title, with its count, then the name of each of its files.
  const listGroups = () =>
    findList()
      .queryAllByRole('tree')
      .map((list) => [
        document.getElementById(list.getAttribute('aria-labelledby') ?? '')?.textContent,
        ...within(list).getAllByRole('treeitem').map(readWords),
      ]);
  const findView = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });

  it('shows the whole branch once it has commits: the files not committed yet, then the others, with their lines', async () => {
    await drawBranch();

    expect({
      views: screen.getAllByRole<HTMLInputElement>('radio').map((radio) => [radio.labels?.[0]?.textContent, radio.checked]),
      groups: listGroups(),
      message: screen.queryByText('Choose a file to see its diff.') !== null,
    }).toEqual({
      views: [
        ['Uncommitted', false],
        ['Whole branch', true],
        ['By commit', false],
      ],
      groups: [
        ['Not committed1', 'Modified draft.ts 3 lines added, 1 line removed'],
        ['Committed2', 'Added done.ts 19 lines added', 'Modified logo.png'],
      ],
      message: true,
    });
  });

  it('reads the diff of the file chosen in its group', async () => {
    const file = generateChangedFile({ path: 'one.ts' });
    const { devaim } = await drawBranch(
      generateBranchChanges({ uncommitted: [file], committed: { files: [{ ...file }], commits: [first], hasOlderCommits: false } }),
    );
    const [notCommitted, committed] = findList().getAllByTitle('one.ts') as [HTMLElement, HTMLElement];

    await userEvent.click(committed);
    await settle();
    const current = [notCommitted, committed].map((button) => button.getAttribute('aria-current'));
    await userEvent.click(notCommitted);
    await settle();

    expect({ current, scopes: devaim.fetchDiff.mock.calls.map(([, , scope]) => scope) }).toEqual({
      current: [null, 'true'],
      scopes: [{ kind: 'committed' }, { kind: 'uncommitted' }],
    });
  });

  it('lists the commits, newest last, and shows the files of the one chosen with the diff of the first', async () => {
    const { host, devaim } = await drawBranch();
    await userEvent.click(findView('By commit'));
    const commits = within(screen.getByRole('list', { name: /^Commits/ }));
    const names = commits.getAllByRole('button').map(readWords);
    const groupsBefore = listGroups();

    await userEvent.click(commits.getByRole('button', { name: /docs: the page/ }));
    await settle();

    expect({
      names,
      groupsBefore,
      groups: listGroups(),
      current: commits.getByRole('button', { current: true }).textContent,
      path: readDiffPath(host)?.replace(/\s+/g, ' '),
      calls: devaim.fetchDiff.mock.calls,
    }).toEqual({
      names: ['a41d0e2 feat: archive Agent · just now', '3f2a1c9 docs: the page Lea · just now · 19 lines added'],
      groupsBefore: [],
      groups: [['Files in 3f2a1c92', 'Added done.ts 19 lines added', 'Modified logo.png']],
      current: expect.stringContaining('docs: the page') as string,
      path: 'done.ts · 3f2a1c9',
      calls: [[PROJECT.id, done, { kind: 'commit', hash: second.hash }, { worktreePath: OWN }]],
    });
  });

  it('names the commit beside the path in By commit only', async () => {
    const { host } = await drawBranch();
    const readPath = () => readDiffPath(host);
    await userEvent.click(findView('By commit'));
    await userEvent.click(screen.getByRole('button', { name: /docs: the page/ }));
    await userEvent.click(findFile('done.ts'));
    const inCommits = readPath();

    await userEvent.click(findView('Whole branch'));

    expect({ inCommits, inBranch: readPath() }).toEqual({ inCommits: 'done.ts · 3f2a1c9', inBranch: 'done.ts' });
  });

  it.each([
    {
      language: 'en',
      views: ['Uncommitted', 'Whole branch', 'By commit'],
      expected: ['The working tree is clean.', 'This branch changes nothing yet.', 'This branch has no commit yet.'],
    },
    {
      language: 'fr',
      views: ['Non commitées', 'Toute la branche', 'Par commit'],
      expected: ['Le répertoire de travail est propre.', 'Cette branche ne modifie encore rien.', "Cette branche n'a encore aucun commit."],
    },
  ] as const)('says that nothing changed in each view, in $language', async ({ language, views, expected }) => {
    const { host } = await drawBranch(generateBranchChanges(), language);
    const messages: Array<string | undefined> = [];

    for (const view of views) {
      await userEvent.click(findView(view));
      messages.push(host.querySelector('.diff-message')?.textContent);
    }

    expect({ messages, hasCommits: screen.queryByRole('list', { name: /^Commits/ }) !== null }).toEqual({
      messages: expected,
      hasCommits: false,
    });
  });

  it('says that git does not find the base branch in the views that need it, and still lists the files not committed yet', async () => {
    await drawBranch(generateBranchChanges({ baseBranch: 'develop', uncommitted: [draft], committed: null }));
    const hasWarning = () => screen.queryByText(/shares with develop/) !== null;
    const inUncommitted = { hasWarning: hasWarning(), isChosen: findView('Uncommitted').checked };

    await userEvent.click(findView('Whole branch'));
    const inBranch = { hasWarning: hasWarning(), groups: listGroups().map(([title]) => title) };
    await userEvent.click(findView('By commit'));

    expect({ inUncommitted, inBranch, inCommits: hasWarning() }).toEqual({
      inUncommitted: { hasWarning: false, isChosen: true },
      inBranch: { hasWarning: true, groups: ['Not committed1'] },
      inCommits: true,
    });
  });

  it.each([{ hasOlderCommits: true }, { hasOlderCommits: false }])(
    'says whether the branch has older commits: $hasOlderCommits',
    async ({ hasOlderCommits }) => {
      await drawBranch(generateBranchChanges({ committed: { files: [done], commits: [first, second], hasOlderCommits } }));

      await userEvent.click(findView('By commit'));

      expect(screen.queryByText('Only the 2 latest commits show.') !== null).toBe(hasOlderCommits);
    },
  );

  it('starts the diff at its top in another commit, even for the same file', async () => {
    await drawBranch(generateBranchChanges({ committed: { files: [logo], commits: [first, second], hasOlderCommits: false } }));
    await userEvent.click(findView('By commit'));
    await userEvent.click(screen.getByRole('button', { name: /feat: archive/ }));
    await settle();
    findDiff().scrollTop = 200;

    await userEvent.click(screen.getByRole('button', { name: /docs: the page/ }));
    await userEvent.click(findFile('logo.png'));
    await settle();

    expect(findDiff().scrollTop).toBe(0);
  });

  it.each(['Whole branch', 'By commit'])('has no accessibility issue in the view %s', async (view) => {
    const { host } = await drawBranch({ ...changes, committed: { files: [done], commits: [first, second], hasOlderCommits: true } });
    await userEvent.click(findView(view));
    if (view === 'By commit') await userEvent.click(screen.getByRole('button', { name: /docs: the page/ }));
    else await userEvent.click(findFile('done.ts'));
    await settle();

    expect(await listAxeViolations(host)).toEqual([]);
  });
});

describe('the focus in the list of commits', () => {
  it('goes on from the next commit still listed when an amend takes away the one with the focus', async () => {
    const [one, two, three] = [generateBranchCommit(), generateBranchCommit(), generateBranchCommit()] as const;
    const answer = (...commits: (typeof one)[]) => generateBranchChanges({ committed: { files: FILES, commits, hasOlderCommits: false } });
    const reads = vi
      .fn()
      .mockResolvedValueOnce(answer(one, two, three))
      .mockResolvedValue(answer(one, three));
    await drawChanges({ calls: { fetchChanges: reads } });
    await userEvent.click(screen.getByRole('radio', { name: 'By commit' }));
    screen.getByRole('button', { name: new RegExp(two.subject) }).focus();

    await readAgain();

    expect(document.activeElement).toBe(screen.getByRole('button', { name: new RegExp(three.subject) }));
  });
});

describe('the focus in the list of commits, once a rebase wrote them all again', () => {
  it('stays at the same place', async () => {
    const commits = ['one', 'two', 'three'].map((subject) => generateBranchCommit({ subject }));
    const answer = (listedCommits: typeof commits) =>
      generateBranchChanges({ committed: { files: FILES, commits: listedCommits, hasOlderCommits: false } });
    const rebased = commits.map(({ subject }) => generateBranchCommit({ subject }));
    const reads = vi.fn().mockResolvedValueOnce(answer(commits)).mockResolvedValue(answer(rebased));
    await drawChanges({ calls: { fetchChanges: reads } });
    await userEvent.click(screen.getByRole('radio', { name: 'By commit' }));
    screen.getByRole('button', { name: / two / }).focus();

    await readAgain();

    expect(document.activeElement).toBe(screen.getByRole('button', { name: / two / }));
  });
});

describe('the focus in the list of files', () => {
  it('follows a file among the committed ones once the agent commits it', async () => {
    const reads = vi
      .fn()
      .mockResolvedValueOnce(listed(FILES))
      .mockResolvedValue(
        generateBranchChanges({
          uncommitted: FILES.slice(2),
          committed: { files: FILES.slice(0, 2).map((file) => ({ ...file })), commits: [generateBranchCommit()], hasOlderCommits: false },
        }),
      );
    await drawChanges({ calls: { fetchChanges: reads } });
    findFile('two.ts').focus();

    await readAgain();

    const list = document.activeElement?.closest('ul');
    expect({
      title: document.activeElement?.getAttribute('title'),
      group: document.getElementById(list?.getAttribute('aria-labelledby') ?? '')?.textContent,
    }).toEqual({
      title: 'two.ts',
      group: 'Committed2',
    });
  });

  // Draws FILES, gives the focus to one of them, then reads the files left.
  async function readWithFocus(focused: string, left: ChangedFile[]): Promise<Element | null> {
    const reads = vi.fn().mockResolvedValueOnce(listed(FILES)).mockResolvedValue(listed(left));
    await drawChanges({ calls: { fetchChanges: reads } });
    findFile(focused).focus();
    await readAgain();
    return document.activeElement;
  }
  const [one, two, three, four] = FILES as [ChangedFile, ChangedFile, ChangedFile, ChangedFile];

  it.each([
    {
      does: 'stays on a file listed later since',
      focused: 'two.ts',
      left: [three, four, generateChangedFile({ path: 'new.ts' }), one, two],
      expected: 'two.ts',
    },
    { does: 'goes to the file that takes the place of the one gone', focused: 'two.ts', left: [one, three, four], expected: 'three.ts' },
    { does: 'goes to the last file when the last one is gone', focused: 'two.ts', left: [one, three], expected: 'three.ts' },
  ])('$does', async ({ focused, left, expected }) => {
    expect((await readWithFocus(focused, left))?.getAttribute('title')).toBe(expected);
  });

  it('stays on a path listed twice when one of the two leaves', async () => {
    const path = 'moved.ts';
    const deleted = generateChangedFile({ path, status: 'D' });
    const created = generateChangedFile({ path, status: 'U', isUntracked: true });
    const reads = vi
      .fn()
      .mockResolvedValueOnce(listed([deleted, one, created]))
      .mockResolvedValue(listed([created, one]));
    await drawChanges({ calls: { fetchChanges: reads } });
    findList().getAllByTitle(path)[1]?.focus();

    await readAgain();

    expect(document.activeElement).toBe(findFile(path));
  });

  it('goes to the next file still listed when the files before it leave too', async () => {
    const five = generateChangedFile({ path: 'five.ts' });
    const reads = vi
      .fn()
      .mockResolvedValueOnce(listed([...FILES, five]))
      .mockResolvedValue(listed([four, five]));
    await drawChanges({ calls: { fetchChanges: reads } });
    findFile('three.ts').focus();

    await readAgain();

    expect(document.activeElement).toBe(findFile('four.ts'));
  });

  it('does not scroll the list, which the user may be reading elsewhere', async () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');

    await readWithFocus('two.ts', [one, three, four]);

    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  });

  it('goes to the list once it is empty', async () => {
    expect(await readWithFocus('two.ts', [])).toBe(screen.getByRole('group', { name: 'Changed files' }));
  });

  it('is not taken from elsewhere, nor from the page, when a file leaves the list', async () => {
    const reads = vi
      .fn()
      .mockResolvedValueOnce(listed(FILES))
      .mockResolvedValueOnce(listed([two, three, four]))
      .mockResolvedValue(listed([three, four]));
    await drawChanges({ calls: { fetchChanges: reads } });
    await readAgain();
    const onPage = document.activeElement;
    await userEvent.click(findFile('three.ts'));
    await settle();
    findLine().focus();

    await readAgain();

    expect({ onPage, onDiff: document.activeElement }).toEqual({ onPage: document.body, onDiff: findLine() });
  });
});
