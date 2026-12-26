import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import type { BranchChanges, ChangedFile, InvokeApi, Project } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { generateBranchChanges } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { REFRESH_BUTTON_PLACE, cloneWithRefreshButtonPlace, describeMarkup } from '#test-support/markup.ts';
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
const DIFF = 'diff --git a/one.ts b/one.ts\n@@ -1 +1 @@\n-old\n+new\n';

// Mounts the tab, shown, on a main process that answers FILES, each with DIFF, or the calls given.
async function drawChanges({
  calls = {},
  project = PROJECT,
  language = 'en',
}: { calls?: Partial<InvokeApi>; project?: Project; language?: Language } = {}) {
  const devaim = createFakeDevaim({ fetchChanges: () => Promise.resolve(listed(FILES)), fetchDiff: () => Promise.resolve(DIFF), ...calls });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [project]);
  const { host } = await app.mountScreen(ChangesView, { projectId: PROJECT.id, isShown: true });
  await settle();
  return { host, devaim };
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
const findFile = (path: string) => screen.getByTitle(path);
const findDiff = () => screen.getByLabelText('Diff');

function describeHtml(html: string) {
  const template = document.createElement('div');
  template.innerHTML = html;
  return describeMarkup(template);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('ChangesView', () => {
  it('draws the files and the diff as the old window did, with a place for each error and what a screen reader needs', async () => {
    const files = [
      generateChangedFile({ path: 'one.ts' }),
      generateChangedFile({ path: '.github/ci.yml', status: 'U', isUntracked: true }),
      generateChangedFile({ path: 'link', status: 'T' }),
    ];
    const { host } = await drawChanges({ calls: { fetchChanges: () => Promise.resolve(listed(files)) }, project: WITH_SIDE });

    await userEvent.click(findFile('one.ts'));
    await settle();

    const buildFile = (path: string, { letter, meaning, isChosen }: { letter: string; meaning: string; isChosen?: boolean }) =>
      `<li><button class="file-item${isChosen ? ' is-selected' : ''}" type="button" title="${path}"${isChosen ? ' aria-current="true"' : ''}>` +
      `<span class="file-status status-${letter}" role="img" aria-label="${meaning}" title="${meaning}">${letter}</span>` +
      `<span class="file-path"><bdi dir="ltr">${path}</bdi></span></button></li>`;
    // The markup of the old window, from devaim 0.8.0, with what the new one adds:
    // - in the list, its focus, the role of the letters, the current file and the direction of the paths
    // - the box and the role of the diff, the id of the select and a place for each error
    const oldMarkup = [
      '<div class="changes-panel"><div class="panel-toolbar"><span class="panel-toolbar-title">Uncommitted changes</span><div class="toolbar-actions">',
      `<select id="${screen.getByRole('combobox').id}" class="select select-narrow" aria-label="Branch"><option value="${OWN}">dev-1</option><option value="${SIDE}">dev-1-side</option></select>`,
      `<span class="muted">3 changed files</span>${REFRESH_BUTTON_PLACE}</div></div>`,
      '<p class="form-error" role="alert" hidden></p>',
      '<div class="changes-body"><ul class="file-list" tabindex="-1" aria-label="Changed files">',
      buildFile('one.ts', { letter: 'M', meaning: 'Modified', isChosen: true }),
      buildFile('.github/ci.yml', { letter: 'U', meaning: 'New' }),
      buildFile('link', { letter: 'T', meaning: 'T' }),
      '</ul><div class="file-diff"><p class="form-error" role="alert" hidden></p><pre class="diff-view" tabindex="0" role="region" aria-label="Diff">',
      '<span class="diff-meta">diff --git a/one.ts b/one.ts\n</span><span class="diff-hunk">@@ -1 +1 @@\n</span>',
      '<span class="diff-removed">-old\n</span><span class="diff-added">+new\n</span></pre></div></div></div>',
    ].join('');
    expect(describeMarkup(cloneWithRefreshButtonPlace(host))).toEqual(describeHtml(oldMarkup));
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

  it.each([
    { language: 'en', summary: 'No change', clean: 'The working tree is clean.' },
    { language: 'fr', summary: 'Aucune modification', clean: 'Le répertoire de travail est propre.' },
  ] as const)('says that nothing changed, in $language', async ({ language, summary, clean }) => {
    await drawChanges({ calls: { fetchChanges: () => Promise.resolve(listed([])) }, language });

    expect({ hasSummary: screen.queryByText(summary) !== null, hasClean: screen.queryByText(clean) !== null }).toEqual({
      hasSummary: true,
      hasClean: true,
    });
  });

  it('counts no file until they are read, nor when they cannot be read, and shows no branch when there is no choice', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const reads = answerWhenTold<[string, string?], BranchChanges>();
    await drawChanges({ calls: { fetchChanges: reads.call } });
    const listTexts = () => ({
      bar: screen.getByText('Uncommitted changes').parentElement?.textContent,
      diff: findDiff().textContent,
      hasPicker: screen.queryByRole('combobox') !== null,
    });

    const whileRead = listTexts();
    vi.advanceTimersByTime(MINUTE_MS);
    reads.answers[0]?.reject(new Error('fatal'));
    await settle();

    const empty = { diff: '', hasPicker: false };
    expect({ whileRead, onceFailed: listTexts() }).toEqual({
      whileRead: { bar: 'Uncommitted changesReading…', ...empty },
      onceFailed: { bar: 'Uncommitted changesRefresh', ...empty },
    });
  });

  it('shows the files of the branch picked', async () => {
    const side = generateChangedFile({ path: 'side.ts' });
    const { devaim } = await drawChanges({
      calls: { fetchChanges: (_, worktreePath) => Promise.resolve(listed(worktreePath === SIDE ? [side] : FILES)) },
      project: WITH_SIDE,
    });

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Branch' }), 'dev-1-side');
    await settle();
    await userEvent.click(findFile('side.ts'));

    expect({
      files: within(screen.getByRole('list'))
        .getAllByRole('button')
        .map((button) => button.title),
      diffCalls: devaim.fetchDiff.mock.calls,
    }).toEqual({ files: ['side.ts'], diffCalls: [[PROJECT.id, side, { kind: 'uncommitted' }, SIDE]] });
  });

  it('says that it reads, and tells the files are busy, while the user waits for them, then when they were read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const reads = answerWhenTold<[string, string?], BranchChanges>();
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

  it('draws again only the lines of the diff that changed', async () => {
    const diffs = vi.fn().mockResolvedValueOnce('+one\n+two\n+three\n').mockResolvedValue('+one\n+2\n+three\n+four\n');
    await drawChanges({ calls: { fetchDiff: diffs } });
    await userEvent.click(findFile('one.ts'));
    await settle();
    const lines = [...findDiff().childNodes].filter((node) => node instanceof HTMLElement).map((line) => line.firstChild);

    await readAgain();

    const isKept = (node: ChildNode | null | undefined) => Boolean(node?.isConnected);
    expect({ kept: lines.map(isKept), text: findDiff().textContent }).toEqual({
      kept: [true, false, true],
      text: '+one\n+2\n+three\n+four\n',
    });
  });

  it('tells only one file as chosen when its path is listed twice', async () => {
    const path = 'moved.ts';
    const files = [generateChangedFile({ path, status: 'D' }), generateChangedFile({ path, status: 'U', isUntracked: true })];
    await drawChanges({ calls: { fetchChanges: () => Promise.resolve(listed(files)) } });

    await userEvent.click(screen.getByRole('button', { name: /New/ }));
    await settle();

    const describeFile = (button: HTMLElement) => ({
      isCurrent: button.getAttribute('aria-current'),
      isColored: button.classList.contains('is-selected'),
    });
    expect(screen.getAllByTitle(path).map(describeFile)).toEqual([
      { isCurrent: null, isColored: false },
      { isCurrent: 'true', isColored: true },
    ]);
  });

  it('starts the diff at its top when another file is chosen, and keeps the scroll when the same one changes', async () => {
    const diffs = vi.fn().mockResolvedValueOnce(DIFF).mockResolvedValue(`${DIFF}+another\n`);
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

describe('the focus in the list of files', () => {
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
    { does: 'goes to the last file when the last one is gone', focused: 'four.ts', left: [one, two], expected: 'two.ts' },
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
    screen.getAllByTitle(path)[1]?.focus();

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
    expect(await readWithFocus('two.ts', [])).toBe(screen.getByRole('list', { name: 'Changed files' }));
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
    findDiff().focus();

    await readAgain();

    expect({ onPage, onDiff: document.activeElement }).toEqual({ onPage: document.body, onDiff: findDiff() });
  });
});
