import { userEvent } from '@testing-library/user-event';
import { screen, within } from '@testing-library/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { projectsQuery } from '#renderer/projects/index.ts';
import { buildCodeColors } from '#renderer/shared/widgets/code/code-colors.ts';
import { DEVAIM_LIGHT } from '#shared/code-viewer-themes/devaim-themes.ts';
import type { BranchChanges, ChangedFile, ChangesPlace, InvokeApi, Project, RepositoryPullRequests } from '#shared/contract';
import type { Language } from '#shared/i18n/languages.ts';
import { answerWhenTold } from '#test-support/answers.ts';
import { pickBranch } from '#test-support/branch-picker.ts';
import { createFakeDevaim } from '#test-support/fake-devaim.ts';
import { readDiffPath } from '#test-support/diff-path.ts';
import { generateBranchChanges, generateBranchCommit, generateProjectBranch } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateDiffOfFile } from '#test-support/generators/diff-of-file.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { generateSettings } from '#test-support/generators/settings.ts';
import { listAxeViolations } from '#test-support/render-component.ts';
import { createScreenApp } from '#test-support/screen-app.ts';
import { useViewedFiles } from '../application/use-viewed-files.ts';
import { type FileChoice, listFileGroups } from '../domain/changes-views.ts';
import { listBranchEntries } from '../domain/project-branches.ts';
import { fingerprintDiff, reviewBranchKey, viewedFileKey } from '../domain/viewed-files.ts';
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
    fetchBranches: () => Promise.resolve([generateProjectBranch({ name: project.branch, worktreePath: project.worktreePath })]),
    countUncommittedFiles: () => Promise.resolve({}),
    fetchPullRequests: () => Promise.resolve([]),
    ...calls,
  });
  const app = createScreenApp({ devaim, language });
  app.data.queryClient.setQueryData(projectsQuery(devaim).queryKey, [project]);
  const { host, mounted } = await app.mountScreen(ChangesView, { projectId: PROJECT.id, isShown: true });
  await settle();
  return { host, devaim, mounted, queryClient: app.data.queryClient };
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
const viewedIsDisabled = () => findViewed().getAttribute('aria-disabled') === 'true';
const readProgress = () => screen.getByRole('progressbar', { name: 'Review progress' }).getAttribute('aria-valuetext');
const readSavedMarks = () => localStorage.getItem(`changesViewed:${PROJECT.id}`);

async function seedMarks(name: string, files: readonly ChangedFile[], scope: FileChoice['scope'] = { kind: 'uncommitted' }): Promise<void> {
  const branch = reviewBranchKey({ key: OWN, name });
  const revision = await fingerprintDiff(DIFF);
  localStorage.setItem(
    `changesViewed:${PROJECT.id}`,
    JSON.stringify(files.map((file) => [viewedFileKey(branch, { file, scope }), { revision }])),
  );
}

async function openForReview(path: string): Promise<void> {
  await userEvent.click(findFile(path));
  await vi.waitFor(() => {
    expect(viewedIsDisabled()).toBe(false);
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

  it('announces matching progress without saying the entire folder is Viewed', async () => {
    const files = ['src/one.ts', 'src/two.ts'].map((path) => generateChangedFile({ path }));
    await drawChanges({ calls: { fetchChanges: () => Promise.resolve(listed(files)) } });
    await openForReview('src/one.ts');
    await userEvent.click(findViewed());

    await userEvent.type(screen.getByRole('searchbox', { name: 'Filter changed files' }), 'one.ts');

    expect(readProgress()).toBe('1 / 1 viewed');
    expect(screen.getAllByRole('status').some((status) => status.textContent === '1 / 1 viewed')).toBe(true);
    expect(within(findList().getByRole('treeitem', { name: /^src / })).queryByRole('img', { name: 'All files viewed' })).toBeNull();
  });

  it('reveals the newly selected row when stepping', async () => {
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    await drawChanges();
    await userEvent.click(findFile('one.ts'));
    const next = screen.getByRole('button', { name: 'Next file' });
    scroll.mockClear();

    await userEvent.click(next);

    expect(scroll.mock.contexts).toEqual([findFile('three.ts')]);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', inline: 'nearest', container: 'nearest' });
    expect(document.activeElement).toBe(next);
  });

  it('leaves a replacement mark intact when an answer belongs to its previous mark', async () => {
    const branch = listBranchEntries({ project: PROJECT, branches: [], pullRequests: [] })[0];
    if (!branch) throw new Error('Expected the project branch.');
    const file = generateChangedFile({ path: 'one.ts' });
    const choice = { file, scope: { kind: 'uncommitted' } } as const;
    const groups = listFileGroups('uncommitted', listed([file]), undefined);
    const viewed = await createScreenApp().mountComposable(() =>
      useViewedFiles(
        PROJECT.id,
        shallowRef(branch),
        shallowRef(choice),
        {
          diff: shallowRef(DIFF),
          failed: shallowRef(false),
          comparisonBase: shallowRef(undefined),
          readAt: shallowRef(0),
          commits: shallowRef(undefined),
        },
        () => Promise.resolve(true),
      ),
    );
    await vi.waitUntil(() => viewed.chosen.value.canToggle);
    await viewed.setViewed(true);
    const [previous] = viewed.planChecks(branch, groups, []).checks;
    if (!previous) throw new Error('Expected a pending check.');
    await viewed.setViewed(false);
    await viewed.setViewed(true);

    viewed.finishChecks([{ check: previous, revision: 'a stale result with a different patch' }], []);

    expect(viewed.isViewed(choice)).toBe(true);
  });

  it('bounds Viewed checks and starts another check when one finishes', async () => {
    const files = ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'].map((path) => generateChangedFile({ path }));
    await seedMarks(PROJECT.branch, files);
    const pending = answerWhenTold<[string], ReturnType<typeof generateDiffOfFile>>();

    await drawChanges({
      calls: {
        fetchChanges: () => Promise.resolve(listed(files)),
        fetchDiff: (_, file) => pending.call(file.path),
      },
    });

    expect(pending.call.mock.calls).toEqual([['a.ts'], ['b.ts'], ['c.ts']]);
    pending.answers[0]?.resolve(DIFF);
    await vi.waitFor(() => {
      expect(pending.call.mock.calls).toEqual([['a.ts'], ['b.ts'], ['c.ts'], ['d.ts']]);
    });
    for (const answer of pending.answers) answer.resolve(DIFF);
    await vi.waitFor(() => {
      expect(pending.call.mock.calls).toEqual([['a.ts'], ['b.ts'], ['c.ts'], ['d.ts'], ['e.ts']]);
    });
    pending.answers[4]?.resolve(DIFF);
    await vi.waitFor(() => {
      expect(readProgress()).toBe('5 / 5 viewed');
    });
  });

  it('forgets a mark if a patch disappears and comes back unchanged', async () => {
    let files = FILES;
    await drawChanges({ calls: { fetchChanges: () => Promise.resolve(listed(files)) } });
    await openForReview('one.ts');
    await userEvent.click(findViewed());
    await openForReview('two.ts');

    files = FILES.filter(({ path }) => path !== 'one.ts');
    await readAgain();

    await vi.waitFor(() => {
      expect(readSavedMarks()).toBeNull();
    });
    files = FILES;
    await readAgain();
    await openForReview('one.ts');
    expect(findViewed().checked).toBe(false);
  });

  it('keeps the incoming branch mark when the branch name arrives before its files', async () => {
    const old = generateChangedFile({ path: 'old.ts' });
    const newer = generateChangedFile({ path: 'newer.ts' });
    let name = PROJECT.branch;
    let files = Promise.resolve(listed([old]));
    const changes = answerWhenTold<[], BranchChanges>();
    await seedMarks('dev-other', [newer]);
    const saved = readSavedMarks();
    const { devaim } = await drawChanges({
      calls: {
        fetchChanges: () => files,
        fetchBranches: () => Promise.resolve([generateProjectBranch({ worktreePath: OWN, name })]),
      },
    });
    files = changes.call();
    name = 'dev-other';
    devaim.fetchBranches.mockClear();

    await readAgain();

    expect(devaim.fetchBranches.mock.calls.length).toBeGreaterThan(0);
    expect(findFile(old.path)).toBeDefined();
    expect(readSavedMarks()).toBe(saved);
    changes.answers[0]?.resolve(listed([newer]));
    await vi.waitFor(() => {
      expect(readProgress()).toBe('1 / 1 viewed');
    });
  });

  it('keeps the outgoing branch mark when files arrive before the picker learns the branch name', async () => {
    const old = generateChangedFile({ path: 'old.ts' });
    const newer = generateChangedFile({ path: 'newer.ts' });
    let name = PROJECT.branch;
    let files = [old];
    // The picker Refresh sees an older branch read. The separate verification must start a fresh read.
    const picker = answerWhenTold<[], ReturnType<typeof generateProjectBranch>[]>();
    let holdPicker = false;
    await seedMarks(PROJECT.branch, [old]);
    const saved = readSavedMarks();
    await drawChanges({
      calls: {
        fetchChanges: () => Promise.resolve(listed(files)),
        fetchBranches: () => {
          if (holdPicker) {
            holdPicker = false;
            return picker.call();
          }
          return Promise.resolve([generateProjectBranch({ worktreePath: OWN, name })]);
        },
      },
    });
    await vi.waitFor(() => {
      expect(readProgress()).toBe('1 / 1 viewed');
    });
    files = [newer];
    name = 'dev-other';
    holdPicker = true;

    await readAgain();

    await screen.findByText('Some viewed files could not be checked. Changes will try again.');
    expect(findFile(newer.path)).toBeDefined();
    expect(readSavedMarks()).toBe(saved);
    picker.answers[0]?.resolve([generateProjectBranch({ worktreePath: OWN, name })]);
  });

  it.each([false, true])('keeps a saved mark while reopening against another base (file listed: %s)', async (isListed) => {
    const file = generateChangedFile({ path: 'committed.ts' });
    const uncommitted = [generateChangedFile({ path: 'draft.ts' })];
    const base = 'dev-lower';
    const pullRequests: RepositoryPullRequests[] = [
      { repositoryId: 'default', pullRequests: [generateBranchPullRequest({ headRefName: PROJECT.branch, baseRefName: base })] },
    ];
    const github = answerWhenTold<[], RepositoryPullRequests[]>();
    let stackedDiff = DIFF;
    const calls: Partial<InvokeApi> = {
      fetchChanges: (_, place) => {
        const stacked = place?.stackedOn?.name === base;
        const files = stacked || isListed ? [file] : [];
        return Promise.resolve(
          generateBranchChanges({
            baseBranch: stacked ? base : 'dev',
            uncommitted,
            committed: { files, commits: [], hasOlderCommits: false },
          }),
        );
      },
      fetchDiff: (_, __, ___, place) =>
        Promise.resolve(place?.stackedOn?.name === base ? stackedDiff : generateDiffOfFile('different base')),
    };
    const { mounted } = await drawChanges({ calls: { ...calls, fetchPullRequests: () => Promise.resolve(pullRequests) } });
    await openForReview(file.path);
    await userEvent.click(findViewed());
    const saved = readSavedMarks();
    expect(saved).toContain(base);
    mounted.unmount();
    await nextTick();

    const { devaim } = await drawChanges({ calls: { ...calls, fetchPullRequests: github.call } });

    await userEvent.click(screen.getByRole('radio', { name: 'Whole branch' }));

    await vi.waitFor(() => {
      expect(devaim.fetchBranches.mock.calls.length).toBeGreaterThanOrEqual(3);
    });
    await settle();
    expect(readSavedMarks()).toBe(saved);
    expect(readProgress()).toBe(isListed ? '0 / 2 viewed' : '0 / 1 viewed');
    github.answers[0]?.resolve(pullRequests);
    await vi.waitFor(() => {
      expect(readProgress()).toBe('1 / 2 viewed');
    });

    stackedDiff = generateDiffOfFile(HUNKS.replace('+new', '+changed on the original base'));
    await readAgain();
    await vi.waitFor(() => {
      expect(readSavedMarks()).toBeNull();
    });
  });

  it('reads and marks the listed comparison even if the stacked ref becomes available before opening the file', async () => {
    const file = generateChangedFile({ path: 'committed.ts' });
    const base = 'dev-lower';
    const pullRequests: RepositoryPullRequests[] = [
      { repositoryId: 'default', pullRequests: [generateBranchPullRequest({ headRefName: PROJECT.branch, baseRefName: base })] },
    ];
    let refExists = false;
    const { devaim } = await drawChanges({
      calls: {
        fetchPullRequests: () => Promise.resolve(pullRequests),
        fetchChanges: (_, place) =>
          Promise.resolve(
            generateBranchChanges({
              baseBranch: refExists && place?.stackedOn?.name === base ? base : 'dev',
              committed: { files: [file], commits: [], hasOlderCommits: false },
            }),
          ),
        fetchDiff: (_, __, ___, place) =>
          Promise.resolve(refExists && place?.stackedOn?.name === base ? generateDiffOfFile(HUNKS.replace('+new', '+stacked')) : DIFF),
      },
    });
    await vi.waitFor(() => {
      expect(devaim.fetchChanges).toHaveBeenCalledWith(PROJECT.id, { worktreePath: OWN, stackedOn: { name: base } });
    });
    refExists = true;

    await openForReview(file.path);
    await userEvent.click(findViewed());

    expect(devaim.fetchDiff).toHaveBeenCalledExactlyOnceWith(
      PROJECT.id,
      file,
      { kind: 'committed' },
      {
        worktreePath: OWN,
        stackedOn: { name: 'dev' },
      },
    );
    expect(within(findDiff()).getByText('new')).toBeDefined();
    const saved = readSavedMarks();
    expect(saved).toContain('"comparisonBase":"dev"');
    await readAgain();
    await vi.waitFor(() => {
      expect(within(findDiff()).getByText('stacked')).toBeDefined();
      expect(readProgress()).toBe('0 / 1 viewed');
    });
    expect(readSavedMarks()).toBe(saved);
  });

  it.each([false, true])(
    'discards a held comparison after the file list reports a different base (old patch changed: %s)',
    async (edited) => {
      const file = generateChangedFile({ path: 'committed.ts' });
      const base = 'dev-lower';
      const pullRequest = generateBranchPullRequest({ headRefName: PROJECT.branch, baseRefName: base });
      const old = answerWhenTold<[], ReturnType<typeof generateDiffOfFile>>();
      const replacement = answerWhenTold<[], ReturnType<typeof generateDiffOfFile>>();
      const stacked = generateDiffOfFile(HUNKS.replace('+new', '+stacked patch'));
      let refExists = false;
      let held = false;
      let stackedReads = 0;
      await drawChanges({
        calls: {
          fetchPullRequests: () => Promise.resolve([{ repositoryId: 'default', pullRequests: [pullRequest] }]),
          fetchChanges: () =>
            Promise.resolve(
              generateBranchChanges({
                baseBranch: refExists ? base : 'dev',
                committed: { files: [file], commits: [], hasOlderCommits: false },
              }),
            ),
          fetchDiff: (_, __, ___, place) => {
            if (place?.stackedOn?.name === base) {
              return ++stackedReads === 1 ? Promise.resolve(stacked) : replacement.call();
            }
            return held ? old.call() : Promise.resolve(DIFF);
          },
        },
      });
      await openForReview(file.path);
      await userEvent.click(findViewed());
      const saved = readSavedMarks();
      expect(saved).toContain('"comparisonBase":"dev"');
      held = true;
      await readAgain();
      await vi.waitFor(() => {
        expect(old.answers).toHaveLength(1);
      });

      refExists = true;
      await readAgain();
      await vi.waitFor(() => {
        expect(within(findDiff()).getByText('stacked patch')).toBeDefined();
      });
      expect(readProgress()).toBe('0 / 1 viewed');
      old.answers[0]?.resolve(edited ? generateDiffOfFile(HUNKS.replace('+new', '+edited old patch')) : DIFF);
      await vi.waitFor(() => {
        expect(replacement.answers).toHaveLength(1);
      });

      expect(readProgress()).toBe('0 / 1 viewed');
      expect(readSavedMarks()).toBe(saved);
      replacement.answers[0]?.resolve(stacked);
    },
  );

  it('discards a changed patch read across a checkout in the same worktree', async () => {
    let name = PROJECT.branch;
    let hold = false;
    const answer = answerWhenTold<[], ReturnType<typeof generateDiffOfFile>>();
    await drawChanges({
      calls: {
        fetchBranches: () => Promise.resolve([generateProjectBranch({ worktreePath: OWN, name })]),
        fetchDiff: (_, file) => (hold && file.path === 'one.ts' ? answer.call() : Promise.resolve(DIFF)),
      },
    });
    await openForReview('one.ts');
    await userEvent.click(findViewed());
    await openForReview('two.ts');
    const saved = readSavedMarks();
    hold = true;
    await readAgain();
    await vi.waitFor(() => {
      expect(answer.answers).toHaveLength(1);
    });

    name = 'dev-other';
    answer.answers[0]?.resolve(generateDiffOfFile(HUNKS.replace('+new', '+different branch')));

    await screen.findByText('Some viewed files could not be checked. Changes will try again.');
    expect(readSavedMarks()).toBe(saved);
  });

  it('finishes verification of the open commit diff after moving to the next file', async () => {
    const first = generateChangedFile({ path: 'first.ts' });
    const second = generateChangedFile({ path: 'second.ts' });
    const commit = generateBranchCommit({ subject: 'Demo commit', files: [first, second] });
    const changes = generateBranchChanges({ committed: { files: [first, second], commits: [commit], hasOlderCommits: false } });
    const answer = answerWhenTold<[], ReturnType<typeof generateDiffOfFile>>();
    await seedMarks(PROJECT.branch, [first], { kind: 'commit', hash: commit.hash });
    await drawChanges({
      calls: {
        fetchChanges: () => Promise.resolve(changes),
        fetchDiff: (_, file) => (file.path === first.path ? answer.call() : Promise.resolve(DIFF)),
      },
    });
    await userEvent.click(screen.getByRole('radio', { name: 'By commit' }));
    await userEvent.click(screen.getByRole('button', { name: /Demo commit/ }));
    await vi.waitFor(() => {
      expect(answer.answers).toHaveLength(1);
    });

    await userEvent.click(screen.getByRole('button', { name: 'Next file' }));
    answer.answers[0]?.resolve(DIFF);

    await vi.waitFor(() => {
      expect(readProgress()).toBe('1 / 2 viewed');
    });
    expect(answer.call).toHaveBeenCalledTimes(1);
  });

  it('keeps the old patch visible but cannot mark it while reading its replacement', async () => {
    let hold = false;
    const answer = answerWhenTold<[], ReturnType<typeof generateDiffOfFile>>();
    await drawChanges({ calls: { fetchDiff: () => (hold ? answer.call() : Promise.resolve(DIFF)) } });
    await openForReview('one.ts');
    hold = true;

    await readAgain();

    expect(answer.answers).toHaveLength(1);
    expect(within(findDiff()).getByText('new')).toBeDefined();
    expect(viewedIsDisabled()).toBe(true);
    expect(readSavedMarks()).toBeNull();
    answer.answers[0]?.resolve(generateDiffOfFile(HUNKS.replace('+new', '+different')));
    await vi.waitFor(() => {
      expect(viewedIsDisabled()).toBe(false);
    });
  });

  it('cannot re-mark the old patch while a refresh still waits for the branch check', async () => {
    const branch = generateProjectBranch({ name: PROJECT.branch, worktreePath: OWN });
    const held = answerWhenTold<[], (typeof branch)[]>();
    let waitingForSweep = false;
    let refreshReads = 0;
    const { devaim } = await drawChanges({
      calls: {
        fetchBranches: () => (waitingForSweep && ++refreshReads === 2 ? held.call() : Promise.resolve([branch])),
        fetchDiff: () => Promise.resolve(waitingForSweep ? generateDiffOfFile(HUNKS.replace('+new', '+edited')) : DIFF),
      },
    });
    await openForReview('one.ts');
    await userEvent.click(findViewed());
    devaim.fetchDiff.mockClear();
    waitingForSweep = true;

    await readAgain();

    expect(held.answers).toHaveLength(1);
    expect(devaim.fetchDiff).not.toHaveBeenCalled();
    expect(within(findDiff()).getByText('new')).toBeDefined();
    await userEvent.click(findViewed());
    expect(viewedIsDisabled()).toBe(true);
    expect(readSavedMarks()).toBeNull();
    held.answers[0]?.resolve([branch]);
    await vi.waitFor(() => {
      expect(viewedIsDisabled()).toBe(false);
    });
  });

  it('can mark a slow new diff after an automatic file-list read shares it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const held = answerWhenTold<[], ReturnType<typeof generateDiffOfFile>>();
    const drawing = drawChanges({ calls: { fetchDiff: held.call } });
    await vi.advanceTimersByTimeAsync(10);
    const { devaim } = await drawing;
    findFile('one.ts').click();
    await vi.advanceTimersByTimeAsync(1);
    expect(held.answers).toHaveLength(1);
    const before = devaim.fetchChanges.mock.calls.length;

    await vi.advanceTimersByTimeAsync(6_100);
    held.answers[0]?.resolve(DIFF);

    expect(devaim.fetchChanges.mock.calls.length).toBeGreaterThan(before);
    expect(held.answers).toHaveLength(1);
    await vi.waitFor(() => {
      expect(viewedIsDisabled()).toBe(false);
    });
  });

  it.each([false, true])('shares a slow commit checkout check only while the commit list is unchanged (%s)', async (changed) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const file = generateChangedFile({ path: 'committed.ts' });
    const commit = generateBranchCommit({ subject: 'Demo commit', files: [file] });
    const later = generateBranchCommit({ hash: 'later', subject: 'New detached commit', files: [] });
    const branch = generateProjectBranch({ name: PROJECT.branch, worktreePath: OWN });
    const held = answerWhenTold<[], (typeof branch)[]>();
    let commits = [commit];
    let hold = false;
    const drawing = drawChanges({
      calls: {
        fetchBranches: () => (hold ? held.call() : Promise.resolve([branch])),
        fetchChanges: () => Promise.resolve(generateBranchChanges({ committed: { files: [file], commits, hasOlderCommits: false } })),
      },
    });
    await vi.advanceTimersByTimeAsync(10);
    const { devaim } = await drawing;
    screen.getByRole('radio', { name: 'By commit' }).click();
    await vi.advanceTimersByTimeAsync(1);
    hold = true;
    screen.getByRole('button', { name: /Demo commit/ }).click();
    await vi.advanceTimersByTimeAsync(1);
    expect(held.answers).toHaveLength(1);
    const before = devaim.fetchChanges.mock.calls.length;
    if (changed) commits = [commit, later];

    await vi.advanceTimersByTimeAsync(6_100);
    held.answers[0]?.resolve([branch]);

    expect(devaim.fetchChanges.mock.calls.length).toBeGreaterThan(before);
    if (changed) {
      expect(held.answers.length).toBeGreaterThan(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(viewedIsDisabled()).toBe(true);
      for (const answer of held.answers.slice(1)) answer.resolve([{ ...branch, name: '' }]);
      await vi.waitFor(() => {
        expect(screen.getByText('Some viewed files could not be checked. Changes will try again.')).toBeDefined();
      });
      expect(viewedIsDisabled()).toBe(true);
    } else {
      expect(held.answers).toHaveLength(1);
      await vi.waitFor(() => {
        expect(viewedIsDisabled()).toBe(false);
      });
    }
  });

  it('refuses to save a Viewed commit when an unchanged poll shared a checkout check from before detaching', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const file = generateChangedFile({ path: 'committed.ts' });
    const commit = generateBranchCommit({ subject: 'Demo commit', files: [file] });
    const changes = generateBranchChanges({ committed: { files: [file], commits: [commit], hasOlderCommits: false } });
    const branch = generateProjectBranch({ name: PROJECT.branch, worktreePath: OWN });
    const held = answerWhenTold<[], (typeof branch)[]>();
    const readBranch = vi.fn<InvokeApi['fetchBranches']>().mockResolvedValue([branch]);
    const drawing = drawChanges({ calls: { fetchChanges: () => Promise.resolve(changes), fetchBranches: readBranch } });
    await vi.advanceTimersByTimeAsync(10);
    const { devaim } = await drawing;
    screen.getByRole('radio', { name: 'By commit' }).click();
    await vi.advanceTimersByTimeAsync(1);
    readBranch.mockImplementationOnce(held.call);
    screen.getByRole('button', { name: /Demo commit/ }).click();
    await vi.advanceTimersByTimeAsync(1);
    expect(held.answers).toHaveLength(1);
    const before = devaim.fetchChanges.mock.calls.length;
    readBranch.mockResolvedValue([{ ...branch, name: '' }]);
    await vi.advanceTimersByTimeAsync(6_100);
    expect(devaim.fetchChanges.mock.calls.length).toBeGreaterThan(before);
    held.answers[0]?.resolve([branch]);
    await vi.waitFor(() => {
      expect(viewedIsDisabled()).toBe(false);
    });

    findViewed().click();

    await vi.waitFor(() => {
      expect(screen.getByText('Some viewed files could not be checked. Changes will try again.')).toBeDefined();
    });
    expect(findViewed().checked).toBe(false);
    expect(viewedIsDisabled()).toBe(true);
    expect(readSavedMarks()).toBeNull();
  });

  it('saves the Viewed action for its original commit file after opening another diff', async () => {
    const files = ['first.ts', 'second.ts'].map((path) => generateChangedFile({ path }));
    const commit = generateBranchCommit({ subject: 'Demo commit', files });
    const changes = generateBranchChanges({ committed: { files, commits: [commit], hasOlderCommits: false } });
    const branch = generateProjectBranch({ name: PROJECT.branch, worktreePath: OWN });
    const held = answerWhenTold<[], (typeof branch)[]>();
    const readBranch = vi.fn<InvokeApi['fetchBranches']>().mockResolvedValue([branch]);
    await drawChanges({ calls: { fetchChanges: () => Promise.resolve(changes), fetchBranches: readBranch } });
    await userEvent.click(screen.getByRole('radio', { name: 'By commit' }));
    await userEvent.click(screen.getByRole('button', { name: /Demo commit/ }));
    await openForReview('first.ts');
    readBranch.mockImplementationOnce(held.call);
    await userEvent.click(findViewed());
    expect(held.answers).toHaveLength(1);
    expect(readProgress()).toBe('0 / 2 viewed');

    await openForReview('second.ts');
    held.answers[0]?.resolve([branch]);

    await vi.waitFor(() => {
      expect(readProgress()).toBe('1 / 2 viewed');
    });
    expect(within(findFile('first.ts')).getByRole('img', { name: 'Viewed' })).toBeDefined();
    expect(findViewed().checked).toBe(false);
    expect(readSavedMarks()).toContain('first.ts');
  });

  it.each([false, true])(
    'replaces an older diff after refreshing a pull request outside the project (already Viewed: %s)',
    async (viewed) => {
      const outside = generateBranchPullRequest({ number: 209, baseRefName: PROJECT.branch });
      const file = generateChangedFile({ path: 'committed.ts' });
      const other = generateChangedFile({ path: 'other.ts' });
      const changes = generateBranchChanges({ committed: { files: [file, other], commits: [], hasOlderCommits: false } });
      const held = answerWhenTold<[], ReturnType<typeof generateDiffOfFile>>();
      const replacement = viewed ? DIFF : generateDiffOfFile(HUNKS.replace('+new', '+fresh'));
      const diff = vi.fn<InvokeApi['fetchDiff']>().mockResolvedValue(replacement);
      const { devaim } = await drawChanges({
        project: WITH_SIDE,
        calls: {
          fetchDiff: diff,
          fetchChanges: () => Promise.resolve(changes),
          fetchPullRequests: () => Promise.resolve([{ repositoryId: 'default', pullRequests: [outside] }]),
        },
      });
      await pickBranch('#209');
      if (viewed) {
        await openForReview(file.path);
        await userEvent.click(findViewed());
        await openForReview(other.path);
      }
      diff.mockImplementationOnce(held.call);
      devaim.fetchDiff.mockClear();
      await userEvent.click(findFile(file.path));
      await vi.waitFor(() => {
        expect(held.answers).toHaveLength(1);
      });

      await readAgain();
      held.answers[0]?.resolve(generateDiffOfFile(HUNKS.replace('+new', '+older read')));

      await vi.waitFor(() => {
        expect(devaim.fetchDiff).toHaveBeenCalledTimes(2);
        expect(viewedIsDisabled()).toBe(false);
      });
      expect(within(findDiff()).getByText(viewed ? 'new' : 'fresh')).toBeDefined();
      if (viewed) {
        expect(findViewed().checked).toBe(true);
        await userEvent.click(findViewed());
        expect(findViewed().checked).toBe(false);
      }
      expect(viewedIsDisabled()).toBe(false);
      await userEvent.click(findViewed());
      expect(findViewed().checked).toBe(true);
    },
  );

  it.each([false, true])('keeps the review of a pull request that gains a worktree (initially behind: %s)', async (behind) => {
    const pullRequest = generateBranchPullRequest({ number: 209, baseRefName: PROJECT.branch });
    const file = generateChangedFile({ path: 'committed.ts' });
    const changes = generateBranchChanges({ committed: { files: [file], commits: [], hasOlderCommits: false } });
    const worktreePath = '/worktrees/pull-request';
    const local = { branch: pullRequest.headRefName, worktreePath, repositoryId: 'default', isAgentActive: false };
    let localDiff = behind ? generateDiffOfFile(HUNKS.replace('+new', '+older local patch')) : DIFF;
    const { devaim, queryClient } = await drawChanges({
      project: WITH_SIDE,
      calls: {
        fetchPullRequests: () => Promise.resolve([{ repositoryId: 'default', pullRequests: [pullRequest] }]),
        fetchChanges: (_, place) => Promise.resolve(place?.outside || place?.worktreePath === worktreePath ? changes : listed([])),
        fetchDiff: (_, __, ___, place) => Promise.resolve(place?.worktreePath === worktreePath ? localDiff : DIFF),
        fetchBranches: () =>
          Promise.resolve([
            generateProjectBranch({ name: PROJECT.branch, worktreePath: OWN }),
            generateProjectBranch({ name: local.branch, worktreePath }),
          ]),
      },
    });
    await pickBranch('#209');
    await openForReview(file.path);
    await userEvent.click(findViewed());
    expect(readProgress()).toBe('1 / 1 viewed');
    const savedOutside = readSavedMarks();

    queryClient.setQueryData(projectsQuery(devaim).queryKey, [{ ...WITH_SIDE, branches: [...(WITH_SIDE.branches ?? []), local] }]);
    if (behind) {
      await vi.waitFor(() => {
        expect(within(findDiff()).getByText('older local patch')).toBeDefined();
      });
      await settle();
      expect(readProgress()).toBe('0 / 1 viewed');
      expect(readSavedMarks()).toBe(savedOutside);
      localDiff = DIFF;
      await readAgain();
    }

    await vi.waitFor(() => {
      expect(devaim.fetchDiff).toHaveBeenCalledWith(PROJECT.id, file, { kind: 'committed' }, expect.objectContaining({ worktreePath }));
      expect(readProgress()).toBe('1 / 1 viewed');
    });
    expect(findViewed().checked).toBe(true);
    await userEvent.click(findViewed());
    expect(readSavedMarks()).toBeNull();
  });

  it('can mark an outside-PR file again after unmarking it during overlapping refreshes', async () => {
    const pullRequest = generateBranchPullRequest({ number: 209, baseRefName: PROJECT.branch });
    const file = generateChangedFile({ path: 'committed.ts' });
    const changes = generateBranchChanges({ committed: { files: [file], commits: [], hasOlderCommits: false } });
    const held = answerWhenTold<[], ReturnType<typeof generateDiffOfFile>>();
    const readDiff = vi.fn<InvokeApi['fetchDiff']>().mockResolvedValue(DIFF);
    const { devaim } = await drawChanges({
      project: WITH_SIDE,
      calls: {
        fetchChanges: (_, place) => Promise.resolve(place?.outside ? changes : listed([])),
        fetchPullRequests: () => Promise.resolve([{ repositoryId: 'default', pullRequests: [pullRequest] }]),
        fetchDiff: readDiff,
      },
    });
    await pickBranch('#209');
    await openForReview(file.path);
    await userEvent.click(findViewed());
    readDiff.mockImplementationOnce(held.call);
    devaim.fetchDiff.mockClear();
    await readAgain();
    await vi.waitFor(() => {
      expect(held.answers).toHaveLength(1);
    });

    await readAgain();
    await userEvent.click(findViewed());
    held.answers[0]?.resolve(generateDiffOfFile(HUNKS.replace('+new', '+old read')));

    await vi.waitFor(() => {
      expect(devaim.fetchDiff).toHaveBeenCalledTimes(2);
      expect(viewedIsDisabled()).toBe(false);
    });
    expect(within(findDiff()).getByText('new')).toBeDefined();
    await userEvent.click(findViewed());
    expect(findViewed().checked).toBe(true);
  });

  it('cannot count or re-mark a cached patch when the selected replacement times out', async () => {
    const held = answerWhenTold<[], ReturnType<typeof generateDiffOfFile>>();
    let stall = false;
    await drawChanges({ calls: { fetchDiff: () => (stall ? held.call() : Promise.resolve(DIFF)) } });
    await openForReview('one.ts');
    await userEvent.click(findViewed());
    const saved = readSavedMarks();
    stall = true;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    findRefresh().click();
    await vi.advanceTimersByTimeAsync(50);
    expect(held.answers).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(15_100);

    expect(readProgress()).toBe('0 / 4 viewed');
    expect(viewedIsDisabled()).toBe(true);
    expect(within(findDiff()).getByText('new')).toBeDefined();
    expect(screen.getByText('Some viewed files could not be checked. Changes will try again.')).toBeDefined();
    expect(readSavedMarks()).toBe(saved);
    held.answers[0]?.resolve(DIFF);
    await vi.advanceTimersByTimeAsync(0);
    expect(findViewed().checked).toBe(false);
  });

  it('excludes a failed selected check from progress and retries the saved mark', async () => {
    let fail = false;
    await drawChanges({ calls: { fetchDiff: () => (fail ? Promise.reject(new Error('held Git failure')) : Promise.resolve(DIFF)) } });
    await openForReview('one.ts');
    await userEvent.click(findViewed());
    const saved = readSavedMarks();
    fail = true;

    await readAgain();

    await screen.findByText('held Git failure');
    await vi.waitFor(() => {
      expect(readProgress()).toBe('0 / 4 viewed');
    });
    expect(findViewed().checked).toBe(false);
    expect(readSavedMarks()).toBe(saved);
    fail = false;
    await readAgain();
    await vi.waitFor(() => {
      expect(findViewed().checked).toBe(true);
    });
  });

  it('excludes a previously verified mark if opening its diff fails between refreshes', async () => {
    let fail = false;
    await drawChanges({
      calls: {
        fetchDiff: (_, file) =>
          fail && file.path === 'one.ts' ? Promise.reject(new Error('Cannot open this diff')) : Promise.resolve(DIFF),
      },
    });
    await openForReview('one.ts');
    await userEvent.click(findViewed());
    await openForReview('two.ts');
    const saved = readSavedMarks();
    fail = true;

    await userEvent.click(findFile('one.ts'));

    await screen.findByText('Cannot open this diff');
    expect(readProgress()).toBe('0 / 4 viewed');
    expect(readSavedMarks()).toBe(saved);
  });

  it('excludes a previously verified mark if its open patch cannot be tied to the current branch', async () => {
    let canReadBranch = true;
    await drawChanges({
      calls: {
        fetchBranches: () =>
          canReadBranch
            ? Promise.resolve([generateProjectBranch({ worktreePath: OWN, name: PROJECT.branch })])
            : Promise.reject(new Error('Cannot read the current branch')),
      },
    });
    await openForReview('one.ts');
    await userEvent.click(findViewed());
    await openForReview('two.ts');
    const saved = readSavedMarks();
    canReadBranch = false;

    await userEvent.click(findFile('one.ts'));

    await screen.findByText('Some viewed files could not be checked. Changes will try again.');
    expect(readProgress()).toBe('0 / 4 viewed');
    expect(readSavedMarks()).toBe(saved);
  });

  it('recovers a different review when an abandoned diff never answers', async () => {
    const first = generateChangedFile({ path: 'first.ts' });
    const second = generateChangedFile({ path: 'second.ts' });
    const alreadyOpen = generateChangedFile({ path: 'open.ts' });
    const commit = generateBranchCommit({ subject: 'Demo commit', files: [alreadyOpen, second] });
    const changes = generateBranchChanges({
      uncommitted: [first],
      committed: { files: [alreadyOpen, second], commits: [commit], hasOlderCommits: false },
    });
    const held = answerWhenTold<[], ReturnType<typeof generateDiffOfFile>>();
    let stall = false;
    await seedMarks(PROJECT.branch, [second], { kind: 'commit', hash: commit.hash });
    const { devaim } = await drawChanges({
      calls: {
        fetchChanges: () => Promise.resolve(changes),
        fetchDiff: (_, file) => (stall && file.path === first.path ? held.call() : Promise.resolve(DIFF)),
      },
    });
    await openForReview(first.path);
    await userEvent.click(findViewed());
    stall = true;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    findRefresh().click();
    await vi.advanceTimersByTimeAsync(50);
    expect(held.answers).toHaveLength(1);
    screen.getByRole('radio', { name: 'By commit' }).click();
    await vi.advanceTimersByTimeAsync(0);
    screen.getByRole('button', { name: /Demo commit/ }).click();
    await vi.advanceTimersByTimeAsync(15_100);

    expect(devaim.fetchDiff).toHaveBeenCalledWith(PROJECT.id, second, { kind: 'commit', hash: commit.hash }, { worktreePath: OWN });
    await vi.waitFor(() => {
      expect(readProgress()).toBe('1 / 2 viewed');
    });
    expect(held.answers).toHaveLength(1);
    held.answers[0]?.resolve(generateDiffOfFile(HUNKS.replace('+new', '+late')));
    await vi.advanceTimersByTimeAsync(0);
    expect(readSavedMarks()).toContain(first.path);
  });

  it('steps across groups in the visible order and keeps keyboard focus at the end', async () => {
    const root = generateChangedFile({ path: 'root.ts' });
    const files = ['src/z.ts', 'last.ts', 'src/a.ts'].map((path) => generateChangedFile({ path }));
    const changes = generateBranchChanges({ uncommitted: [root], committed: { files, commits: [], hasOlderCommits: false } });
    const { host } = await drawChanges({ calls: { fetchChanges: () => Promise.resolve(changes) } });
    await userEvent.click(findFile(root.path));
    const stepper = within(screen.getByRole('group', { name: 'Navigate changed files' }));
    const next = stepper.getByRole('button', { name: 'Next file' });
    const previous = stepper.getByRole('button', { name: 'Previous file' });
    const first = previous.getAttribute('aria-disabled');
    next.focus();

    await userEvent.keyboard('{Enter}');
    const second = readDiffPath(host);
    await userEvent.keyboard('{Enter}');
    const third = readDiffPath(host);
    await userEvent.keyboard('{Enter}');
    const last = readDiffPath(host);
    await userEvent.keyboard('{Enter}');

    expect({
      first,
      second,
      third,
      last,
      current: readDiffPath(host),
      position: stepper.getByText('4 / 4').textContent,
      disabled: next.getAttribute('aria-disabled'),
      focus: document.activeElement,
    }).toEqual({
      first: 'true',
      second: 'src/a.ts',
      third: 'src/z.ts',
      last: 'last.ts',
      current: 'last.ts',
      position: '4 / 4',
      disabled: 'true',
      focus: next,
    });
  });

  it('pauses stepping when the selected file is folded or filtered out', async () => {
    const files = ['src/one.ts', 'two.ts'].map((path) => generateChangedFile({ path }));
    const { host } = await drawChanges({ calls: { fetchChanges: () => Promise.resolve(listed(files)) } });
    await userEvent.click(findFile('src/one.ts'));
    const stepper = within(screen.getByRole('group', { name: 'Navigate changed files' }));
    const next = stepper.getByRole('button', { name: 'Next file' });
    const folder = findList().getByRole('treeitem', { name: /^src / });
    const filter = screen.getByRole('searchbox', { name: 'Filter changed files' });

    await userEvent.click(folder);
    const folded = next.getAttribute('aria-disabled');
    await userEvent.type(filter, 'two');
    const hidden = stepper.getByText('File hidden').textContent;
    await userEvent.click(next);
    const current = readDiffPath(host);
    await userEvent.clear(filter);
    await userEvent.click(findList().getByRole('treeitem', { name: /^src / }));
    await userEvent.click(next);

    expect({ folded, hidden, current, after: readDiffPath(host) }).toEqual({
      folded: 'true',
      hidden: 'File hidden',
      current: 'src/one.ts',
      after: 'two.ts',
    });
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

    await vi.waitFor(() => {
      expect(readProgress()).toBe('1 / 4 viewed');
    });
    await openForReview('one.ts');

    expect({ checked: findViewed().checked, progress: readProgress() }).toEqual({ checked: true, progress: '1 / 4 viewed' });
  });

  it('clears a filtered, unopened mark on refresh when an edit leaves the line counts unchanged', async () => {
    const hidden = generateChangedFile({ path: 'src/one.ts', lines: { added: 1, removed: 1 } });
    const shown = generateChangedFile({ path: 'two.ts', lines: hidden.lines });
    let hiddenDiff = DIFF;
    const { devaim } = await drawChanges({
      calls: {
        fetchChanges: () => Promise.resolve(listed([hidden, shown])),
        fetchDiff: (_, file) => Promise.resolve(file.path === hidden.path ? hiddenDiff : DIFF),
      },
    });
    await openForReview(hidden.path);
    await userEvent.click(findViewed());
    await openForReview(shown.path);
    await userEvent.click(findViewed());
    const filter = screen.getByRole('searchbox', { name: 'Filter changed files' });
    await userEvent.type(filter, shown.path);
    hiddenDiff = generateDiffOfFile(HUNKS.replace('+new', '+different'));
    devaim.fetchDiff.mockClear();

    await readAgain();
    await vi.waitFor(() => {
      expect(devaim.fetchDiff).toHaveBeenCalledWith(PROJECT.id, hidden, { kind: 'uncommitted' }, { worktreePath: OWN });
      expect(localStorage.getItem(`changesViewed:${PROJECT.id}`)?.includes(hidden.path)).toBe(false);
    });
    await userEvent.clear(filter);

    expect({
      checks: devaim.fetchDiff.mock.calls.filter(([, file]) => file.path === hidden.path).length,
      progress: readProgress(),
      shownIsStillViewed: findViewed().checked,
    }).toEqual({ checks: 1, progress: '1 / 2 viewed', shownIsStillViewed: true });
  });

  it('retries a failed check without forgetting the saved mark', async () => {
    let failed = false;
    await drawChanges({
      calls: { fetchDiff: (_, file) => (failed && file.path === 'one.ts' ? Promise.reject(new Error('EACCES')) : Promise.resolve(DIFF)) },
    });
    await openForReview('one.ts');
    await userEvent.click(findViewed());
    await openForReview('two.ts');
    failed = true;
    await readAgain();
    const notice = await screen.findByText('Some viewed files could not be checked. Changes will try again.');
    const whileFailed = readProgress();
    failed = false;

    await readAgain();

    await vi.waitFor(() => {
      expect({ whileFailed, progress: readProgress(), notice: notice.textContent }).toEqual({
        whileFailed: '0 / 4 viewed',
        progress: '1 / 4 viewed',
        notice: '',
      });
    });
  });

  it('ignores a delayed recheck from the view the user left', async () => {
    let hold = false;
    const delayed = answerWhenTold<[], ReturnType<typeof generateDiffOfFile>>();
    const { devaim } = await drawChanges({
      calls: { fetchDiff: (_, file) => (hold && file.path === 'one.ts' ? delayed.call() : Promise.resolve(DIFF)) },
    });
    await openForReview('one.ts');
    await userEvent.click(findViewed());
    await openForReview('two.ts');
    hold = true;
    await readAgain();
    await vi.waitFor(() => {
      expect(delayed.answers).toHaveLength(1);
    });

    await userEvent.click(screen.getByRole('radio', { name: 'Whole branch' }));
    hold = false;
    delayed.answers[0]?.resolve(generateDiffOfFile(HUNKS.replace('+new', '+old result')));
    await vi.waitFor(() => {
      expect(devaim.fetchDiff.mock.calls.filter(([, file]) => file.path === 'one.ts')).toHaveLength(3);
    });
    await settle();

    expect(readProgress()).toBe('1 / 4 viewed');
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
