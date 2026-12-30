import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { BranchChanges, ChangedFile } from '#shared/contract';
import { generateBranchChanges } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateDiffOfFile } from '#test-support/generators/diff-of-file.ts';
import { createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim, listOpenedUrls } from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject, waitForAgent } from './support/project-steps.ts';
import { chooseTheme } from './support/settings-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const PULL_REQUESTS_FIXTURE = path.join(import.meta.dirname, '..', 'support', 'fixtures', 'gh', 'pull-requests.json');
const ISSUE = { number: 103, title: 'Bulk archive of board cards' };
// A little more than the time between two reads of the files.
const READ_INTERVAL_MS = 5500;
const LONG_TEXT = Array.from({ length: 200 }, (_, index) => `const line${index} = ${index};\n`).join('');
const LONG_DIFF = `@@ -0,0 +1,200 @@\n${LONG_TEXT.replaceAll(/^(?=.)/gm, '+')}`;

describe('Changes', () => {
  it('reads the files as the tab shows, then again and again, but not while it is hidden', async () => {
    const devaim = await launchWithProject();
    const countReads = await countMainProcessCalls(devaim.app, 'fetchChanges');

    await openChanges(devaim);
    await waitUntil(async () => (await countReads()) > 0);
    const readsOnShow = await countReads();
    await waitUntil(async () => (await countReads()) > readsOnShow);
    const readsLater = await countReads();
    await devaim.page.getByRole('tab', { name: 'Issue', exact: true }).click();
    const readsUnderTab = await countReadsDuring(countReads, READ_INTERVAL_MS);
    await openChanges(devaim);
    const readsBeforeSettings = await countReads();
    await devaim.page.getByRole('button', { name: 'Settings' }).click();
    const readsUnderSettings = await countReadsDuring(countReads, READ_INTERVAL_MS);
    const readsHidden = await countReads();
    await findSidebarProject(devaim, ISSUE.title).click();
    await waitUntil(async () => (await countReads()) > readsHidden);

    assert.deepEqual(
      {
        isReadOnShow: readsOnShow > 0,
        isReadLater: readsLater > readsOnShow,
        readsUnderTab,
        isReadOnNextShow: readsBeforeSettings > readsLater,
        readsUnderSettings,
        isReadWithTheProject: (await countReads()) > readsHidden,
      },
      {
        isReadOnShow: true,
        isReadLater: true,
        readsUnderTab: 0,
        isReadOnNextShow: true,
        readsUnderSettings: 0,
        isReadWithTheProject: true,
      },
    );
  });

  it('lists the files changed and not committed yet, and shows the diff of the one chosen', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    fs.writeFileSync(path.join(worktreePath, 'old.ts'), 'export const isOld = true;\n');
    commit(worktreePath, 'old.ts');
    await openChanges(devaim);
    await chooseView(devaim, 'Uncommitted');
    await findPanel(devaim).getByText('The working tree is clean.').waitFor();

    fs.appendFileSync(path.join(worktreePath, 'old.ts'), '// A line of the agent\n');
    fs.writeFileSync(path.join(worktreePath, 'new.ts'), 'export const isNew = true;\n');
    await findRefresh(devaim).click();
    await findFile(devaim, 'old.ts').click();
    await findDiff(devaim).getByText('// A line of the agent').waitFor();
    const linesOfOld = await listLines(devaim);
    await findFile(devaim, 'new.ts').click();
    await findDiff(devaim).getByText('export const isNew = true;').waitFor();

    assert.deepEqual(
      { linesOfOld, files: await listFiles(devaim), linesOfNew: await listLines(devaim) },
      {
        linesOfOld: ['||| @@ -1 +1,2 @@', '1|1|| export const isOld = true;', '|2|+| // A line of the agent'],
        files: ['U New new.ts', 'M Modified old.ts'],
        linesOfNew: ['||| @@ -0,0 +1 @@', '|1|+| export const isNew = true;'],
      },
    );
  });

  it('keeps the file list usable at 200% zoom in a narrow window', async () => {
    const devaim = await launchWithProject();
    const files = ['first.ts', 'second.ts'].map((filePath) => generateChangedFile({ path: filePath }));
    await openChanges(devaim, files);
    await devaim.app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (!window) throw new Error('Expected the project window.');
      window.setContentSize(980, 900);
      window.webContents.setZoomFactor(2);
    });
    await devaim.page.waitForFunction(() => Math.abs(window.innerWidth - 490) <= 4);
    const list = findPanel(devaim).getByRole('group', { name: 'Changed files' });
    await findFile(devaim, 'first.ts').waitFor();

    const { listHeight, rowHeight } = await list.evaluate((element) => ({
      listHeight: element.clientHeight,
      rowHeight: element.querySelector('[data-row]')?.getBoundingClientRect().height ?? 0,
    }));

    assert.ok(rowHeight > 0 && listHeight >= rowHeight, `Expected a full file row in the list, got ${rowHeight} px in ${listHeight} px.`);
    await findFile(devaim, 'first.ts').click();
    assert.equal(await findFile(devaim, 'first.ts').getAttribute('aria-current'), 'true');
  });

  it('tells what each letter means', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [
      generateChangedFile({ path: 'added.ts', status: 'A' }),
      generateChangedFile({ path: 'deleted.ts', status: 'D' }),
      generateChangedFile({ path: 'renamed.ts', status: 'R' }),
      generateChangedFile({ path: 'copied.ts', status: 'C' }),
      generateChangedFile({ path: 'other.ts', status: 'T' }),
    ]);
    await findFile(devaim, 'other.ts').waitFor();

    assert.deepEqual(await listFiles(devaim), [
      'A Added added.ts',
      'C Copied copied.ts',
      'D Deleted deleted.ts',
      'T T other.ts',
      'R Renamed renamed.ts',
    ]);
  });

  it('keeps a saved Viewed mark when a refresh reads the worktree with HEAD detached', async () => {
    const devaim = await launchWithProject();
    const { branch, worktreePath } = devaim.fetchProject(ISSUE.number);
    const name = 'reviewed.ts';
    const file = path.join(worktreePath, name);
    fs.writeFileSync(file, 'base\n');
    commit(worktreePath, name);
    fs.writeFileSync(file, 'reviewed\n');
    await openChanges(devaim);
    await chooseView(devaim, 'Uncommitted');
    await findFile(devaim, name).click();
    const panel = findPanel(devaim);
    const viewed = panel.getByRole('checkbox', { name: 'Viewed' });
    await viewed.check();
    runGit(worktreePath, 'switch', '--detach', 'HEAD');
    fs.writeFileSync(file, 'base\n');

    await findRefresh(devaim).click();

    await findFile(devaim, name).waitFor({ state: 'detached' });
    await panel.getByText('Some viewed files could not be checked. Changes will try again.').waitFor();
    runGit(worktreePath, 'switch', branch);
    fs.writeFileSync(file, 'reviewed\n');
    await findRefresh(devaim).click();
    await findFile(devaim, name).click();
    await waitUntil(() => viewed.isChecked());
    assert.equal(await viewed.isChecked(), true);
  });

  it('keeps focus on Viewed while an automatic poll checks the open patch', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    const name = 'reviewed.ts';
    const file = path.join(worktreePath, name);
    fs.writeFileSync(file, 'original\n');
    commit(worktreePath, name);
    fs.writeFileSync(file, 'updated\n');
    await openChanges(devaim);
    await chooseView(devaim, 'Uncommitted');
    await findFile(devaim, name).click();
    const viewed = findPanel(devaim).getByRole('checkbox', { name: 'Viewed' });
    const unavailable = devaim.page.locator(':disabled, [aria-disabled="true"]');
    const available = devaim.page.locator(':enabled:not([aria-disabled="true"])');
    await viewed.and(available).waitFor();
    const release = await holdMainProcessCalls(devaim.app, 'fetchDiff');
    await viewed.focus();

    await viewed.and(unavailable).waitFor();
    const hasFocusWhileWaiting = await viewed.evaluate((checkbox) => checkbox === document.activeElement);
    await devaim.page.keyboard.press('Space');
    const checkedWhileWaiting = await viewed.isChecked();
    await release();
    await viewed.and(available).waitFor();
    await devaim.page.keyboard.press('Space');

    assert.deepEqual(
      { hasFocusWhileWaiting, checkedWhileWaiting, checkedAfterPoll: await viewed.isChecked() },
      { hasFocusWhileWaiting: true, checkedWhileWaiting: false, checkedAfterPoll: true },
    );
  });

  it('does not save a detached commit as Viewed on the recorded branch', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    runGit(worktreePath, 'switch', '--detach', 'HEAD');
    const name = 'detached.ts';
    fs.writeFileSync(path.join(worktreePath, name), 'detached\n');
    commit(worktreePath, name, 'feat: detached commit');
    await openChanges(devaim);
    await chooseView(devaim, 'By commit');

    await findCommits(devaim)
      .getByRole('button', { name: /detached commit/ })
      .click();

    const panel = findPanel(devaim);
    const viewed = panel.getByRole('checkbox', { name: 'Viewed' });
    await findDiff(devaim).getByText('detached', { exact: true }).waitFor();
    await panel.getByText('Some viewed files could not be checked. Changes will try again.').waitFor();
    assert.equal(await viewed.isDisabled(), true);
    assert.equal(await viewed.isChecked(), false);
  });

  it('checks the checkout again before an already-open commit can be marked after a poll', async () => {
    const devaim = await launchWithProject();
    const { branch, worktreePath } = devaim.fetchProject(ISSUE.number);
    const marked = 'marked.ts';
    const open = 'open.ts';
    const detached = 'detached.ts';
    for (const name of [marked, open]) fs.writeFileSync(path.join(worktreePath, name), `${name}\n`);
    runGit(worktreePath, 'add', marked);
    commit(worktreePath, open, 'feat: named commit');
    await openChanges(devaim);
    await chooseView(devaim, 'By commit');
    await findCommits(devaim)
      .getByRole('button', { name: /named commit/ })
      .click();
    const panel = findPanel(devaim);
    const viewed = panel.getByRole('checkbox', { name: 'Viewed' });
    const progress = panel.getByRole('progressbar', { name: 'Review progress' });
    const available = devaim.page.locator(':enabled:not([aria-disabled="true"])');
    await findFile(devaim, marked).click();
    await viewed.click();
    await waitUntil(async () => (await progress.getAttribute('aria-valuetext')) === '1 / 2 viewed');
    assert.equal(await progress.getAttribute('aria-valuetext'), '1 / 2 viewed');
    await findFile(devaim, open).click();
    await viewed.and(available).waitFor();

    runGit(worktreePath, 'switch', '--detach', 'HEAD');
    fs.writeFileSync(path.join(worktreePath, detached), 'detached\n');
    commit(worktreePath, detached, 'feat: detached commit');
    await findCommits(devaim)
      .getByRole('button', { name: /detached commit/ })
      .waitFor();

    await panel.getByText('Some viewed files could not be checked. Changes will try again.').waitFor();
    await waitUntil(async () => (await progress.getAttribute('aria-valuetext')) === '0 / 2 viewed');
    assert.equal(await progress.getAttribute('aria-valuetext'), '0 / 2 viewed');
    assert.equal(await findFile(devaim, open).getAttribute('aria-current'), 'true');
    assert.equal(await viewed.isDisabled(), true);
    runGit(worktreePath, 'switch', branch);
    await findRefresh(devaim).click();
    await viewed.and(available).waitFor();
    await waitUntil(async () => (await progress.getAttribute('aria-valuetext')) === '1 / 2 viewed');
    assert.equal(await progress.getAttribute('aria-valuetext'), '1 / 2 viewed');
  });

  it('clears the viewed mark of a folded file when its patch changes at the same line count', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    const hidden = 'viewed-files/hidden.ts';
    const shown = 'shown.ts';
    fs.mkdirSync(path.join(worktreePath, 'viewed-files'));
    for (const file of [hidden, shown]) fs.writeFileSync(path.join(worktreePath, file), 'before\n');
    commit(worktreePath, hidden);
    commit(worktreePath, shown);
    for (const file of [hidden, shown]) fs.writeFileSync(path.join(worktreePath, file), 'after\n');
    await openChanges(devaim);
    await chooseView(devaim, 'Uncommitted');
    const panel = findPanel(devaim);
    const progress = panel.getByRole('progressbar', { name: 'Review progress' });
    const viewed = panel.getByRole('checkbox', { name: 'Viewed' });
    await findFile(devaim, hidden).click();
    await viewed.check();
    await findFile(devaim, shown).click();
    await viewed.check();
    const folder = panel.getByRole('treeitem', { name: /^viewed-files/ });
    await folder.click();
    await findFile(devaim, hidden).waitFor({ state: 'detached' });

    fs.writeFileSync(path.join(worktreePath, hidden), 'again\n');
    await findRefresh(devaim).click();
    await waitUntil(async () => (await progress.getAttribute('aria-valuetext')) === '1 / 2 viewed');

    assert.equal(await viewed.isChecked(), true);
    await folder.click();
    await findFile(devaim, hidden).click();
    await findDiff(devaim).getByText('again').waitFor();
    assert.equal(await viewed.isChecked(), false);
  });

  it('steps through the visible tree and keeps the keyboard on Next at the boundary', async () => {
    const devaim = await launchWithProject();
    const files = ['src/z.ts', 'readme.md', 'src/m.md', 'src/a.ts'].map((filePath) => generateChangedFile({ path: filePath }));
    await openChanges(devaim, files);
    await findFile(devaim, 'src/a.ts').click();
    const stepper = findPanel(devaim).getByRole('group', { name: 'Navigate changed files' });
    const next = stepper.getByRole('button', { name: 'Next file' });
    const previous = stepper.getByRole('button', { name: 'Previous file' });
    const filter = findPanel(devaim).getByRole('searchbox', { name: 'Filter changed files' });
    await filter.fill('.ts');
    assert.equal(await previous.getAttribute('aria-disabled'), 'true');

    await next.press('Enter');
    await stepper.getByText('2 / 2').waitFor();
    assert.equal(await findFile(devaim, 'src/z.ts').getAttribute('aria-current'), 'true');
    assert.equal(await next.getAttribute('aria-disabled'), 'true');
    assert.equal(await waitForFocus(next), true);

    await filter.clear();
    await next.press('Enter');
    await stepper.getByText('4 / 4').waitFor();
    assert.equal(await findFile(devaim, 'readme.md').getAttribute('aria-current'), 'true');
    await previous.click();
    await stepper.getByText('3 / 4').waitFor();
    assert.equal(await findFile(devaim, 'src/z.ts').getAttribute('aria-current'), 'true');
  });

  it('drops the diff of a file once committed, and shows it again when the file changes again', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    for (const name of ['kept.ts', 'one.ts']) fs.writeFileSync(path.join(worktreePath, name), 'first\n');
    await openChanges(devaim);
    // The view that shows by itself follows the branch, and the one the user chose stays.
    await chooseView(devaim, 'Whole branch');
    await chooseView(devaim, 'Uncommitted');
    await findFile(devaim, 'one.ts').click();
    await findDiff(devaim).getByText('first').waitFor();

    commit(worktreePath, 'one.ts');
    await findRefresh(devaim).click();
    await findFile(devaim, 'one.ts').waitFor({ state: 'detached' });
    await findDiff(devaim).waitFor({ state: 'detached' });
    const hasMessage = await findPanel(devaim).getByText('Choose a file to see its diff.').isVisible();
    fs.writeFileSync(path.join(worktreePath, 'one.ts'), 'second\n');
    await findRefresh(devaim).click();
    await findDiff(devaim).getByText('second').waitFor();

    assert.deepEqual({ hasMessage, files: await listFiles(devaim) }, { hasMessage: true, files: ['U New kept.ts', 'M Modified one.ts'] });
  });

  it('stays where the user is in the diff when the agent stages the file', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    fs.writeFileSync(path.join(worktreePath, 'long.ts'), LONG_TEXT);
    await openChanges(devaim);
    await findFile(devaim, 'long.ts').click();
    await findDiff(devaim).getByText('const line0 = 0;').waitFor();
    await findDiff(devaim).evaluate((diff) => {
      diff.scrollTop = 600;
    });

    runGit(worktreePath, 'add', 'long.ts');
    await findRefresh(devaim).click();
    await findDiff(devaim).getByText('new file mode 100644').waitFor();

    assert.deepEqual(
      { files: await listFiles(devaim), scrollTop: await findDiff(devaim).evaluate((diff) => diff.scrollTop) },
      { files: ['A Added long.ts'], scrollTop: 600 },
    );
  });

  it('cuts a long diff, and says how much is left', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [generateChangedFile({ path: 'long.ts' })]);
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(buildAddedLines(4500)) });

    await findFile(devaim, 'long.ts').click();
    await findDiff(devaim).getByText('line 3999', { exact: true }).waitFor();

    assert.deepEqual((await listLines(devaim)).slice(3999), ['|3999|+| line 3999', '||| … 501 more lines']);
  });

  it('shows the files of the branch picked, and tells branches of the same name by their folder', async () => {
    const devaim = await launchWithProject();
    const { branch } = devaim.fetchProject(ISSUE.number);
    const side = addWorktree(devaim, 'side');
    fs.writeFileSync(path.join(side, 'side.ts'), 'export const side = 1;\n');
    await openChanges(devaim);
    writeBranches(devaim, [
      { branch: 'dev-side', worktreePath: side },
      { branch: 'dev-twice', worktreePath: '/worktrees/one' },
      { branch: 'dev-twice', worktreePath: '/worktrees/two/' },
    ]);
    await findPicker(devaim).click();
    await findPanel(devaim)
      .getByRole('tab', { name: /^Branches/ })
      .click();
    const branches = await findBranch(devaim, /./).evaluateAll((lines) => lines.map((line) => line.querySelector('[title]')?.textContent));
    await findBranch(devaim, 'dev-side').click();
    await findFile(devaim, 'side.ts').click();
    await findDiff(devaim).getByText('export const side = 1;').waitFor();

    assert.deepEqual(
      { branches, files: await listFiles(devaim) },
      { branches: ['dev-side', 'dev-twice (one)', 'dev-twice (two)'], files: ['U New side.ts'] },
    );
  });

  it('goes back to the branch of the project once the branch shown leaves its list', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    fs.writeFileSync(path.join(worktreePath, 'own.ts'), 'own\n');
    await openChanges(devaim);
    writeBranches(devaim, [{ branch: 'dev-gone', worktreePath: '/worktrees/gone' }]);
    await pickBranch(devaim, 'dev-gone');
    await findAlert(devaim).waitFor();
    const reason = await findAlert(devaim).textContent();

    await devaim.page.getByRole('tab', { name: 'Git tree' }).click();
    await devaim.page.getByRole('button', { name: 'Remove dev-gone from list', exact: true }).click();
    await devaim.page.getByRole('button', { name: 'Remove dev-gone from list', exact: true }).waitFor({ state: 'detached' });
    await openChanges(devaim);
    await findFile(devaim, 'own.ts').waitFor();

    assert.deepEqual(
      { reason, hasPicker: await findPicker(devaim).isVisible(), hasReason: await findAlert(devaim).isVisible() },
      { reason: 'The worktree /worktrees/gone no longer exists on disk.', hasPicker: false, hasReason: false },
    );
  });

  it('reads nothing for the place that a project left, once moved', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim);
    await findPanel(devaim).getByText('The working tree is clean.').waitFor();
    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('main').getByRole('button', { name: 'Move', exact: true }).click();
    const dialog = devaim.page.getByRole('dialog');
    await dialog.getByLabel('Branch', { exact: true }).fill('dev-103-moved');
    await dialog.getByRole('button', { name: 'Move project', exact: true }).click();
    // The project shows afresh, on its first tab.
    await devaim.page.getByRole('region', { name: ISSUE.title }).getByText('dev-103-moved', { exact: true }).waitFor();
    await devaim.page.getByRole('tab', { name: 'Issue', exact: true, selected: true }).waitFor();
    const countReads = await countMainProcessCalls(devaim.app, 'fetchChanges');

    assert.equal(await countReadsDuring(countReads, READ_INTERVAL_MS), 0);
  });

  it('reads nothing for a project once deleted', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [generateChangedFile({ path: 'one.ts' })]);
    await findFile(devaim, 'one.ts').waitFor();
    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('main').getByRole('button', { name: 'Delete', exact: true }).click();
    await devaim.page.getByRole('heading', { name: ISSUE.title }).waitFor({ state: 'detached' });
    const countReads = await countMainProcessCalls(devaim.app, 'fetchChanges');

    assert.equal(await countReadsDuring(countReads, READ_INTERVAL_MS), 0);
  });
});

describe('Changes, the whole branch and its commits', () => {
  it('goes from the files not committed yet to those of the branch as the agent commits, and keeps the file and its diff', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    for (const name of ['done.ts', 'draft.ts']) fs.writeFileSync(path.join(worktreePath, name), `${name}\n`);
    await openChanges(devaim);
    const file = findFile(devaim, 'done.ts');
    await file.click();
    await findDiff(devaim).getByText('done.ts').waitFor();
    const before = { view: await readView(devaim), groups: await listGroups(devaim) };

    // The tab reads by itself, so the focus stays on the file.
    commit(worktreePath, 'done.ts');
    await findPanel(devaim).getByRole('heading', { name: 'Committed 1', exact: true }).waitFor();
    await findDiff(devaim).getByText('new file mode 100644').waitFor();

    assert.deepEqual(
      {
        before,
        after: { view: await readView(devaim), groups: await listGroups(devaim) },
        isStillChosen: await file.getAttribute('aria-current'),
        hasFocus: await waitForFocus(file),
      },
      {
        before: { view: 'Uncommitted', groups: ['Not committed 2: done.ts, draft.ts'] },
        after: { view: 'Whole branch', groups: ['Not committed 1: draft.ts', 'Committed 1: done.ts +1'] },
        isStillChosen: 'true',
        hasFocus: true,
      },
    );
  });

  it('shows the files and the diff of one commit, and keeps the view once the window opens again', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    fs.writeFileSync(path.join(worktreePath, 'one.ts'), 'first\n');
    commit(worktreePath, 'one.ts', 'feat: the first one');
    fs.writeFileSync(path.join(worktreePath, 'one.ts'), 'first\nsecond\n');
    commit(worktreePath, 'one.ts', 'feat: the second one');
    await openChanges(devaim);
    await chooseView(devaim, 'By commit');

    await findCommits(devaim)
      .getByRole('button', { name: /the second one/ })
      .click();
    await findDiff(devaim).getByText('second').waitFor();
    const shown = { groups: await listGroups(devaim), lines: await listLines(devaim) };
    const commits = await findCommits(devaim).getByRole('button').allInnerTexts();
    await devaim.page.reload();
    await findSidebarProject(devaim, ISSUE.title).click();
    await openChanges(devaim);
    await findCommits(devaim).waitFor();

    assert.deepEqual(
      {
        commits: commits.map((text) => /feat: the \w+ one\s+Agent · just now ·\s+\+1$/.test(text)),
        groups: shown.groups.map((group) => group.replace(/in \w{7,}/, 'in <hash>')),
        lines: shown.lines,
        view: await readView(devaim),
      },
      {
        commits: [true, true],
        groups: ['Files in <hash> 1: one.ts +1'],
        lines: ['||| @@ -1 +1,2 @@', '1|1|| first', '|2|+| second'],
        view: 'By commit',
      },
    );
  });

  it('goes from view to view with the arrow keys', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, []);
    await findPanel(devaim).getByText('The working tree is clean.').waitFor();
    await findPanel(devaim).getByRole('radio', { name: 'Uncommitted' }).focus();

    await devaim.page.keyboard.press('ArrowRight');
    await findPanel(devaim).getByText('This branch changes nothing yet.').waitFor();

    assert.deepEqual(
      { view: await readView(devaim), hasFocus: await waitForFocus(findPanel(devaim).getByRole('radio', { name: 'Whole branch' })) },
      { view: 'Whole branch', hasFocus: true },
    );
  });
});

describe('Changes, the lines of a diff', () => {
  it('move under the keyboard, one by one at the edge of the view, and by a page', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [generateChangedFile({ path: 'long.ts' })]);
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(LONG_DIFF) });
    await findFile(devaim, 'long.ts').click();
    await findDiff(devaim).getByText('const line0 = 0;').waitFor();
    const readScroll = () => findDiff(devaim).evaluate((diff) => Math.round(diff.scrollTop));
    const readFocused = () => devaim.page.evaluate(() => document.activeElement?.children[3]?.textContent?.trim());
    const rowHeight = await findDiff(devaim)
      .getByRole('row')
      .first()
      .evaluate((row) => row.getBoundingClientRect().height);
    const pageLines = await findDiff(devaim).evaluate((diff, height) => Math.floor(diff.clientHeight / height), rowHeight);

    await findDiff(devaim).getByRole('row').first().focus();
    const first = await readFocused();
    for (let line = 1; line < pageLines; line += 1) await devaim.page.keyboard.press('ArrowDown');
    const atTheEdge = await readScroll();
    await devaim.page.keyboard.press('ArrowDown');
    await devaim.page.keyboard.press('ArrowDown');
    const pastTheEdge = await readScroll();
    await devaim.page.keyboard.press('End');
    const last = await readFocused();
    await devaim.page.keyboard.press('PageUp');
    const pageBefore = await readFocused();
    await devaim.page.keyboard.press('Home');

    assert.deepEqual(
      { first, atTheEdge, isMovedByALine: pastTheEdge > 0 && pastTheEdge <= 2 * rowHeight, last, pageBefore, top: await readScroll() },
      {
        first: '@@ -0,0 +1,200 @@',
        atTheEdge: 0,
        isMovedByALine: true,
        last: 'const line199 = 199;',
        pageBefore: `const line${200 - pageLines} = ${200 - pageLines};`,
        top: 0,
      },
    );
  });

  it('are copied as the code they are, without their numbers and signs', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [generateChangedFile({ path: 'one.ts' })]);
    await answerEachRead(devaim, 'fetchDiff', {
      value: generateDiffOfFile('@@ -7,3 +7,4 @@\n function run() {\n-  stop();\n+  start();\n+\n }\n'),
    });
    await findFile(devaim, 'one.ts').click();
    await findDiff(devaim).getByText('start();').waitFor();

    const copied = await findDiff(devaim).evaluate((diff) => {
      const rows = diff.querySelectorAll('[role="row"]');
      const [from, to] = [rows[1], rows[rows.length - 1]];
      if (from && to) document.getSelection()?.setBaseAndExtent(from, 0, to, to.childNodes.length);
      return String(document.getSelection());
    });

    assert.equal(copied.trimEnd(), 'function run() {\n  stop();\n  start();\n\n}');
  });
});

describe('Changes, kept in place', () => {
  it('keeps the focus on the file chosen with the keyboard, and when the next read lists it elsewhere', async () => {
    const devaim = await launchWithProject();
    const [one, two] = [generateChangedFile({ path: 'one.ts' }), generateChangedFile({ path: 'two.ts' })];
    await openChanges(devaim, [one, two]);
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(buildAddedLines(1)) });
    const file = findFile(devaim, 'two.ts');
    await file.focus();

    await devaim.page.keyboard.press('Enter');
    await findDiff(devaim).getByText('line 1').waitFor();
    const isFocusedOnceChosen = await waitForFocus(file);
    await answerEachRead(devaim, 'fetchChanges', listing([two, generateChangedFile({ path: 'new.ts' }), one]));
    await waitForNextRead(devaim);

    assert.deepEqual(
      { isFocusedOnceChosen, isFocusedOnceRead: await waitForFocus(file) },
      { isFocusedOnceChosen: true, isFocusedOnceRead: true },
    );
  });

  it('keeps the text selected in the diff, and the scroll, while it reads again', async () => {
    const devaim = await launchWithProject();
    fs.writeFileSync(path.join(devaim.fetchProject(ISSUE.number).worktreePath, 'long.ts'), LONG_TEXT);
    await openChanges(devaim);
    await findFile(devaim, 'long.ts').click();
    const line = findDiff(devaim).getByText('const line40 = 40;');
    await line.waitFor();
    await findDiff(devaim).evaluate((diff) => {
      diff.scrollTop = 600;
    });
    await line.selectText();

    await waitForNextRead(devaim);

    assert.deepEqual(
      { selected: await readSelection(devaim), scrollTop: await findDiff(devaim).evaluate((diff) => diff.scrollTop) },
      { selected: 'const line40 = 40;', scrollTop: 600 },
    );
  });

  it('colors the code in its language, read from the whole file, and in the theme of the window', async () => {
    const devaim = await launchWithProject();
    await chooseTheme(devaim, 'dark');
    await findSidebarProject(devaim, ISSUE.title).click();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    // The change is far from the tag of the script: its hunk alone would show as the text of a page.
    const above = Array.from({ length: 20 }, (_, index) => `const line${index} = ${index};\n`).join('');
    const buildFile = (size: number) => `<script setup lang="ts">\n${above}const size = ${size}; // the size\n</script>\n`;
    fs.writeFileSync(path.join(worktreePath, 'Theme.vue'), buildFile(12));
    commit(worktreePath, 'Theme.vue');
    fs.writeFileSync(path.join(worktreePath, 'Theme.vue'), buildFile(14));
    await openChanges(devaim);
    // Its change that is not committed yet comes first, before the one of the branch.
    await findFile(devaim, 'Theme.vue').first().click();
    const added = findDiff(devaim).getByRole('row').filter({ hasText: 'const size = 14;' });
    const words = { keyword: added.getByText('const', { exact: true }), comment: added.getByText('// the size') };
    await words.comment.waitFor();
    const readColor = (word: Locator) => word.evaluate((element) => getComputedStyle(element).color);
    const readColors = async () => ({ keyword: await readColor(words.keyword), comment: await readColor(words.comment) });

    const dark = await readColors();
    const isNamed = await findPanel(devaim).getByText('Vue', { exact: true }).isVisible();
    await chooseTheme(devaim, 'light');
    await findSidebarProject(devaim, ISSUE.title).click();

    assert.deepEqual(
      { dark, light: await readColors(), isNamed },
      {
        dark: { keyword: 'rgb(197, 151, 246)', comment: 'rgb(157, 164, 174)' },
        light: { keyword: 'rgb(111, 53, 194)', comment: 'rgb(85, 93, 104)' },
        isNamed: true,
      },
    );
  });

  it('keeps the files and the diff when a read fails, and says why once above them, until a read works', async () => {
    const devaim = await launchWithProject();
    const files = [generateChangedFile({ path: 'one.ts' })];
    await openChanges(devaim, files);
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(buildAddedLines(1)) });
    await findFile(devaim, 'one.ts').click();
    await findDiff(devaim).getByText('line 1').waitFor();
    const reason = 'fatal: not a git repository\n\tgit config --global --add safe.directory /repo';
    await answerEachRead(devaim, 'fetchChanges', { error: reason });

    await findRefresh(devaim).click();
    await findAlert(devaim).waitFor();
    await findAlert(devaim).evaluate((alert) => {
      alert.dataset.said = 'once';
    });
    await waitForNextRead(devaim);
    const onceFailed = {
      reasons: await findPanel(devaim).getByText('fatal: not a git repository').count(),
      lines: (await findAlert(devaim).innerText()).split('\n').length,
      said: await findAlert(devaim).getAttribute('data-said'),
      files: await listFiles(devaim),
      diff: await listLines(devaim),
    };
    await answerEachRead(devaim, 'fetchChanges', listing(files));
    await findAlert(devaim).waitFor({ state: 'hidden' });

    assert.deepEqual(
      { onceFailed, files: await listFiles(devaim) },
      {
        onceFailed: { reasons: 1, lines: 2, said: 'once', files: ['M Modified one.ts'], diff: ['||| @@ -0,0 +1,1 @@', '|1|+| line 1'] },
        files: ['M Modified one.ts'],
      },
    );
  });

  it('shows nothing of the file before while it reads the diff of the next one, then starts at its top', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [generateChangedFile({ path: 'one.ts' }), generateChangedFile({ path: 'two.ts' })]);
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(LONG_DIFF) });
    await findFile(devaim, 'one.ts').click();
    await findDiff(devaim).getByText('const line0 = 0;').waitFor();
    await findDiff(devaim).evaluate((diff) => {
      diff.scrollTop = 600;
    });
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(LONG_DIFF.replaceAll('line', 'other')) });
    const release = await holdMainProcessCalls(devaim.app, 'fetchDiff');

    await findFile(devaim, 'two.ts').click();
    await findPanel(devaim).getByText('two.ts', { exact: true }).nth(1).waitFor();
    const isShownWhileRead = await findDiff(devaim).isVisible();
    await release();
    await findDiff(devaim).getByText('const other0 = 0;').waitFor();

    assert.deepEqual(
      { isShownWhileRead, scrollTop: await findDiff(devaim).evaluate((diff) => diff.scrollTop) },
      { isShownWhileRead: false, scrollTop: 0 },
    );
  });

  it('shows no file of the branch before while it reads those of the branch picked', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [generateChangedFile({ path: 'own.ts' })]);
    await findFile(devaim, 'own.ts').waitFor();
    writeBranches(devaim, [{ branch: 'dev-side', worktreePath: '/worktrees/side' }]);
    await findPicker(devaim).waitFor();
    await answerEachRead(devaim, 'fetchChanges', listing([generateChangedFile({ path: 'side.ts' })]));
    const release = await holdMainProcessCalls(devaim.app, 'fetchChanges');

    await pickBranch(devaim, 'dev-side');
    await waitUntil(async () => (await listFiles(devaim)).length === 0);
    const whileRead = await listFiles(devaim);
    await release();
    await findFile(devaim, 'side.ts').waitFor();

    assert.deepEqual({ whileRead, files: await listFiles(devaim) }, { whileRead: [], files: ['M Modified side.ts'] });
  });

  it('writes a path that starts with a dot as it is, and cuts a long one on its left', async () => {
    const devaim = await launchWithProject();
    const longPath = `src/${'folder/'.repeat(20)}end.ts`;
    await openChanges(devaim, [generateChangedFile({ path: '.editorconfig' }), generateChangedFile({ path: longPath })]);
    await findPanel(devaim).getByRole('button', { name: 'Show flat file list' }).click();
    await findFile(devaim, longPath).waitFor();

    assert.deepEqual(
      { dot: await readPlaceOfEnds(devaim, '.editorconfig'), long: await readPlaceOfEnds(devaim, longPath) },
      { dot: { isInOrder: true, isStartShown: true, isEndShown: true }, long: { isInOrder: true, isStartShown: false, isEndShown: true } },
    );
  });

  it('colors a line by what the hunk says, and counts the lines left as they are', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [generateChangedFile({ path: 'query.sql' }), generateChangedFile({ path: 'full.ts' })]);
    const header = 'diff --git a/query.sql b/query.sql\nindex 1a2b3c4..5d6e7f8 100644\n--- a/query.sql\n+++ b/query.sql';
    await answerEachRead(devaim, 'fetchDiff', {
      value: generateDiffOfFile(`${header}\n@@ -1,2 +1,2 @@\n kept\n--- an old comment\n+++ a new sum\n`),
    });
    const colorOf = (line: string) =>
      findDiff(devaim)
        .getByRole('row')
        .filter({ hasText: line })
        .evaluate((row) => getComputedStyle(row).backgroundColor);

    await findFile(devaim, 'query.sql').click();
    await findDiff(devaim).getByText('++ a new sum').waitFor();
    const colors = [await colorOf('kept'), await colorOf('-- an old comment'), await colorOf('++ a new sum')];
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(buildAddedLines(3999)) });
    await findFile(devaim, 'full.ts').click();
    await findDiff(devaim).getByText('line 3999').waitFor();
    const isCutWhenFull = await findDiff(devaim).getByText('more line').isVisible();
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(buildAddedLines(4000)) });
    await findRefresh(devaim).click();
    await findDiff(devaim).getByText('more line').waitFor();

    assert.deepEqual(
      { colors: new Set(colors).size, isCutWhenFull, left: (await listLines(devaim)).at(-1) },
      { colors: 3, isCutWhenFull: false, left: '||| … 1 more line' },
    );
  });

  it('tells a screen reader what changed in each file, and which one is chosen', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [
      generateChangedFile({ path: 'one.ts' }),
      generateChangedFile({ path: 'two.ts', status: 'U', isUntracked: true }),
    ]);

    await findPanel(devaim).getByRole('treeitem', { name: 'New two.ts', exact: true }).click();

    const current = findPanel(devaim).locator('[aria-current="true"]');
    assert.deepEqual(
      {
        modified: await findPanel(devaim).getByRole('treeitem', { name: 'Modified one.ts', exact: true }).count(),
        current: await current.getAttribute('title'),
      },
      { modified: 1, current: 'two.ts' },
    );
  });
});

describe('Changes, the comments for the agent', () => {
  it('go to the agent in one message, with their lines, and are kept until then', async () => {
    const devaim = await launchWithProject(createGithubAnswer().environment);
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    fs.writeFileSync(path.join(worktreePath, 'archive.ts'), 'open();\ncheck(cards);\narchive(cards);\n');
    commit(worktreePath, 'archive.ts', 'feat: archive the cards');
    await openChanges(devaim);
    await findFile(devaim, 'archive.ts').click();
    await addComment(devaim, 'check(cards);', 'Name each missing card.');
    await chooseView(devaim, 'By commit');
    await findCommits(devaim)
      .getByRole('button', { name: /archive the cards/ })
      .click();
    await addComment(devaim, 'archive(cards);', 'Only once.');
    const commits = await findCommits(devaim).getByRole('button').allInnerTexts();

    await devaim.page.reload();
    await findSidebarProject(devaim, ISSUE.title).click();
    await openChanges(devaim);
    const send = findPanel(devaim).getByRole('button', { name: 'Send 2 comments to the agent', exact: true });
    // The agent of the project starts with its workspace.
    await waitForAgent(devaim.page);
    await send.click();
    await findPanel(devaim).getByText('2 comments sent to the agent.').waitFor();

    const output = await openSentComments(devaim);
    for (const words of ['1. archive.ts, line 2', 'Name each missing card.', '2. archive.ts, line 3, in the commit', 'Only once.']) {
      await output.getByText(words).first().waitFor();
    }
    assert.deepEqual(
      { hasCount: commits.map((text) => text.replaceAll(/\s+/g, ' ').endsWith('· 1 comment')), isSendLeft: await send.isVisible() },
      { hasCount: [true], isSendLeft: false },
    );
  });

  it('are written without losing the caret, nor an accent, while the agent changes and commits the file', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    const write = (text: string) => {
      fs.writeFileSync(path.join(worktreePath, 'archive.ts'), text);
    };
    write('open();\ncheck(cards);\narchive(cards);\n');
    await openChanges(devaim);
    await findFile(devaim, 'archive.ts').click();
    await findLine(devaim, 'check(cards);').click();
    await devaim.page.keyboard.press('Enter');
    await devaim.page.keyboard.type('Name card.');
    for (let step = 0; step < 5; step += 1) await devaim.page.keyboard.press('ArrowLeft');
    const session = await devaim.page.context().newCDPSession(devaim.page);
    await session.send('Input.imeSetComposition', { text: '´', selectionStart: 1, selectionEnd: 1 });
    const editor = findEditor(devaim);
    await editor.evaluate((element) => {
      element.addEventListener('compositionend', () => (element.dataset.isEnded = 'true'), { once: true });
      element.addEventListener('blur', () => (element.dataset.isLeft = 'true'), { once: true });
    });
    const readState = async () => ({
      isUnderItsLine: await isUnder(findCommentRow(devaim), findLine(devaim, 'check(cards);')),
      hasFocus: await editor.evaluate((element) => element === document.activeElement),
      isDisturbed: await editor.evaluate((element) => Boolean(element.dataset.isEnded ?? element.dataset.isLeft)),
    });

    write('// More.\n// And more.\nopen();\ncheck(cards);\narchive(cards);\n');
    await findDiff(devaim).getByText('// And more.').waitFor();
    const onceChanged = await readState();
    commit(worktreePath, 'archive.ts');
    await findDiff(devaim).getByText('new file mode 100644').waitFor();
    const onceCommitted = await readState();
    await session.send('Input.insertText', { text: 'é ' });
    const words = await editor.inputValue();
    write('');
    commit(worktreePath, 'archive.ts');
    await findDiff(devaim).getByText('check(cards);').first().waitFor();
    await findPanel(devaim).getByText('On the line as it was:').waitFor();

    const kept = { isUnderItsLine: true, hasFocus: true, isDisturbed: false };
    assert.deepEqual(
      { onceChanged, onceCommitted, words, wordsOnceGone: await editor.inputValue(), hasFocusOnceGone: await waitForFocus(editor) },
      { onceChanged: kept, onceCommitted: kept, words: 'Name é card.', wordsOnceGone: 'Name é card.', hasFocusOnceGone: true },
    );
  });

  it('are written on a file that the agent renames, commits and squashes, without a key lost', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    fs.writeFileSync(path.join(worktreePath, 'first.ts'), 'first();\n');
    commit(worktreePath, 'first.ts');
    fs.writeFileSync(path.join(worktreePath, 'archive.ts'), 'open();\ncheck(cards);\n');
    commit(worktreePath, 'archive.ts', 'feat: archive the cards');
    await openChanges(devaim);
    await chooseView(devaim, 'By commit');
    await findCommits(devaim)
      .getByRole('button', { name: /archive the cards/ })
      .click();
    await findLine(devaim, 'check(cards);').click();
    await devaim.page.keyboard.press('Enter');
    await devaim.page.keyboard.type('One');

    // The commit leaves the branch, and its file is then in the whole branch only.
    runGit(worktreePath, 'reset', '--soft', 'HEAD~1');
    runGit(
      worktreePath,
      '-c',
      'user.name=Agent',
      '-c',
      'user.email=agent@example.com',
      'commit',
      '--no-verify',
      '--amend',
      '-m',
      'feat: all',
    );
    await findCommits(devaim)
      .getByRole('button', { name: /feat: all/ })
      .waitFor();
    await devaim.page.keyboard.type(' two');
    const onceSquashed = await findEditor(devaim).inputValue();
    await devaim.page.keyboard.press('Control+Enter');
    await chooseView(devaim, 'Whole branch');
    await findPanel(devaim).getByRole('button', { name: /^Edit/ }).click();
    runGit(worktreePath, 'mv', 'archive.ts', 'cards.ts');
    await findFile(devaim, 'cards.ts').waitFor();
    await devaim.page.keyboard.type(' three');

    assert.deepEqual(
      { onceSquashed, onceRenamed: await findEditor(devaim).inputValue(), hasFocus: await waitForFocus(findEditor(devaim)) },
      { onceSquashed: 'One two', onceRenamed: 'One two three', hasFocus: true },
    );
  });

  it('are written in Uncommitted without a key lost when the agent commits the file', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    fs.writeFileSync(path.join(worktreePath, 'first.ts'), 'first();\n');
    commit(worktreePath, 'first.ts');
    fs.writeFileSync(path.join(worktreePath, 'archive.ts'), 'open();\ncheck(cards);\n');
    await openChanges(devaim);
    await chooseView(devaim, 'Uncommitted');
    await findFile(devaim, 'archive.ts').click();
    await findLine(devaim, 'check(cards);').click();
    await devaim.page.keyboard.press('Enter');
    await devaim.page.keyboard.type('One');

    commit(worktreePath, 'archive.ts');
    await findFiles(devaim).getByRole('heading', { name: 'Other files with comments 1', exact: true }).waitFor();
    await devaim.page.keyboard.type(' two');
    const inUncommitted = await findEditor(devaim).inputValue();
    await devaim.page.keyboard.press('Control+Enter');
    await chooseView(devaim, 'Whole branch');
    await findDiff(devaim).getByRole('article').getByText('One two').waitFor();

    assert.deepEqual(
      { inUncommitted, isUnderItsLine: await isUnder(findCommentRow(devaim), findLine(devaim, 'check(cards);')) },
      { inUncommitted: 'One two', isUnderItsLine: true },
    );
  });

  it('stay at the same height on screen while the agent writes above them, then takes their line away', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [generateChangedFile({ path: 'long.ts' })]);
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(LONG_DIFF) });
    await findFile(devaim, 'long.ts').click();
    await findLine(devaim, 'const line60 = 60;').click();
    await devaim.page.keyboard.press('Enter');
    await devaim.page.keyboard.type('Here');
    const readTop = async () => Math.round((await findEditor(devaim).boundingBox())?.y ?? -1);
    const before = await readTop();

    const more = Array.from({ length: 40 }, (_, index) => `+more(${index});\n`).join('');
    await answerEachRead(devaim, 'fetchDiff', {
      value: generateDiffOfFile(LONG_DIFF.replace('+const line0 = 0;\n', `${more}+const line0 = 0;\n`)),
    });
    await findDiff(devaim).getByText('more(39);').waitFor();
    const onceMoved = await readTop();
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(LONG_DIFF.replaceAll('line', 'other')) });
    await findDiff(devaim).getByText('const other0 = 0;').waitFor();
    const { y: viewTop, height } = (await findDiff(devaim).boundingBox()) ?? { y: 0, height: 0 };
    const onceGone = await readTop();

    assert.deepEqual(
      { isSteady: Math.abs(onceMoved - before) <= 1, isInViewOnceGone: onceGone >= viewTop && onceGone < viewTop + height },
      { isSteady: true, isInViewOnceGone: true },
    );
  });

  it('take no room from the lines, and keep their words in their card, in a narrow window too', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [generateChangedFile({ path: 'one.ts' })]);
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(buildAddedLines(9)) });
    await findFile(devaim, 'one.ts').click();
    const readLine = (words: string) =>
      findLine(devaim, words).evaluate((line) => {
        const button = line.querySelector('button');
        const text = line.children[3]?.getBoundingClientRect();
        return {
          height: line.getBoundingClientRect().height,
          textLeft: text?.left,
          button: button && getComputedStyle(button.parentElement ?? button).opacity,
        };
      });
    const readCards = () =>
      findPanel(devaim)
        .locator('[data-comment]')
        .evaluateAll((rows) =>
          rows.map((row) => {
            const card = row.querySelector('[role="gridcell"] > *');
            const diff = row.closest('[role="grid"]');
            if (!card || !diff) throw new Error('The comment is not in a diff.');
            const box = card.getBoundingClientRect();
            const outside = [...card.querySelectorAll('button, textarea, p')].filter((part) => {
              const { left, right } = part.getBoundingClientRect();
              return right > left && (left < box.left || right > box.right);
            });
            return {
              outside: outside.map((part) => part.outerHTML),
              isWide: box.width > 0.7 * diff.clientWidth || box.width > 200,
              isCut: card.scrollWidth > card.clientWidth,
            };
          }),
        );

    await findLine(devaim, 'line 5').hover();
    const [hovered, other] = [await readLine('line 5'), await readLine('line 6')];
    await addComment(devaim, 'line 2', 'Short');
    await findPanel(devaim).getByRole('button', { name: /^Edit/ }).click();
    await findEditor(devaim).fill(`One\nTwo\n${'long'.repeat(80)}`);
    await devaim.page.keyboard.press('Control+Enter');
    const linesOfWords = await findDiff(devaim)
      .getByRole('article')
      .getByText('One')
      .evaluate((words) => (words as HTMLElement).innerText.split('\n').length);
    await findLine(devaim, 'line 4').focus();
    await devaim.page.keyboard.press('Enter');
    const wide = await readCards();
    await devaim.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(980, 700);
    });
    await waitUntil(async () => (await devaim.page.evaluate(() => innerWidth)) <= 980);

    const fits = { outside: [], isWide: true, isCut: false };
    assert.deepEqual(
      { hovered, linesOfWords, wide, narrow: await readCards() },
      { hovered: { ...other, button: '1' }, linesOfWords: 3, wide: [fits, fits], narrow: [fits, fits] },
    );
  });

  it('are where their lines are for the Tab key, a screen reader and the mouse, and never in what the user copies', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [generateChangedFile({ path: 'long.ts' })]);
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(`${LONG_DIFF.trimEnd()} // ${'wide '.repeat(80)}\n`) });
    await findFile(devaim, 'long.ts').click();
    await findLine(devaim, 'const line5 = 5;').hover();
    await findPanel(devaim).getByRole('button', { name: 'Comment on this line' }).click();
    await devaim.page.keyboard.type('Under the fifth.');
    await devaim.page.keyboard.press('Control+Enter');
    await addComment(devaim, 'const line2 = 2;', 'Under the second.');

    const focused: string[] = [];
    for (let step = 0; step < 5; step += 1) {
      await devaim.page.keyboard.press('Tab');
      focused.push(await devaim.page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''));
    }
    const session = await devaim.page.context().newCDPSession(devaim.page);
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    await findDiff(devaim).evaluate((diff) => {
      diff.scrollLeft = 300;
    });
    const places = await findCommentRow(devaim).evaluateAll((rows) =>
      rows.map((row) => {
        const [card, diff] = [row.querySelector('article')?.getBoundingClientRect(), row.closest('[role="grid"]')];
        const box = diff?.getBoundingClientRect();
        if (!card || !diff || !box) throw new Error('The comment is not in a diff.');
        return { isInView: card.left >= box.left && card.right <= box.left + diff.clientWidth };
      }),
    );
    const copied = await findDiff(devaim).evaluate((diff) => {
      const [from, to] = [diff.querySelector('[data-line="3"]'), diff.querySelector('[data-line="6"]')];
      if (from && to) document.getSelection()?.setBaseAndExtent(from, 0, to, to.childNodes.length);
      return String(document.getSelection());
    });

    assert.deepEqual(
      { focused, read: readLinesAndComments(nodes), places, copied: copied.trimEnd().split('\n') },
      {
        focused: [
          'Comment on this line',
          ...['Edit the comment, line 3', 'Delete the comment, line 3'],
          ...['Edit the comment, line 6', 'Delete the comment, line 6'],
        ],
        read: ['line0', 'line1', 'line2', 'Under the second.', 'line3', 'line4', 'line5', 'Under the fifth.', 'line6'],
        places: [{ isInView: true }, { isInView: true }],
        copied: [2, 3, 4, 5].map((line) => `const line${line} = ${line};`),
      },
    );
  });

  it('stay when the agent does not take them, and the bar says why', async () => {
    const devaim = await launchWithProject(createGithubAnswer().environment);
    await openChanges(devaim, [generateChangedFile({ path: 'one.ts' })]);
    await answerEachRead(devaim, 'fetchDiff', { value: generateDiffOfFile(buildAddedLines(3)) });
    await findFile(devaim, 'one.ts').click();
    await addComment(devaim, 'line 2', 'Name it.');
    await answerMainProcessCalls(devaim.app, 'sendToAgent', [{ error: 'The agent is busy' }]);

    await findPanel(devaim).getByRole('button', { name: 'Send 1 comment to the agent' }).click();
    await findAlert(devaim).waitFor();

    assert.deepEqual(
      { reason: await findAlert(devaim).textContent(), comments: await findPanel(devaim).getByRole('article').count() },
      { reason: 'The agent is busy', comments: 1 },
    );
  });
});

describe('Changes, the pull request', () => {
  it('is asked to the agent, then shows with its states, even on a branch that the agent renamed, and opens on GitHub', async () => {
    const github = createGithubAnswer();
    const devaim = await launchWithProject(github.environment);
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    fs.writeFileSync(path.join(worktreePath, 'archive.ts'), 'archive(cards);\n');
    await openChanges(devaim);
    await waitForAgent(devaim.page);

    await findCard(devaim).getByRole('button', { name: 'Ask the agent to open the pull request' }).click();
    await findCard(devaim).getByText('You asked the agent to open the pull request.').waitFor();
    await findAgentOutput(devaim).getByText('Open the pull request').first().waitFor();
    runGit(worktreePath, 'branch', '-m', 'feat/bulk-archive');
    github.answer([{ headRefName: 'feat/bulk-archive', isDraft: true, reviewDecision: 'REVIEW_REQUIRED' }]);
    await findRefresh(devaim).click();
    await findCard(devaim).getByText('#201').waitFor();
    const card = (await findCard(devaim).innerText()).replaceAll(/\s+/g, ' ');
    await findCard(devaim).getByRole('button', { name: 'Open on GitHub' }).click();
    await waitUntil(async () => (await listOpenedUrls(devaim.app)).length > 0);

    assert.deepEqual(
      { card, urls: await listOpenedUrls(devaim.app) },
      {
        // With what a screen reader says once the pull request is there.
        card: 'The agent opened the pull request. #201 feat: archive Draft CI passed Review required Open on GitHub',
        urls: ['https://github.com/acme/demo/pull/201'],
      },
    );
  });

  it('keeps its room while GitHub is first read, so that nothing moves under the pointer', async () => {
    const devaim = await launchWithProject();
    const release = await holdMainProcessCalls(devaim.app, 'fetchPullRequests');
    const readPlace = () =>
      findPanel(devaim)
        .getByRole('radiogroup')
        .evaluate((views) => Math.round(views.getBoundingClientRect().top));

    await devaim.page.getByRole('tab', { name: 'Changes' }).click();
    await findCard(devaim).getByText('Reading the pull request…').waitFor();
    const whileRead = await readPlace();
    await release();
    await findCard(devaim).getByText('#201').waitFor();

    assert.equal(await readPlace(), whileRead);
  });

  it('takes no comment once merged, until the branch goes on', async () => {
    const github = createGithubAnswer();
    const devaim = await launchWithProject(github.environment);
    const { worktreePath, branch } = devaim.fetchProject(ISSUE.number);
    fs.writeFileSync(path.join(worktreePath, 'archive.ts'), 'archive(cards);\n');
    commit(worktreePath, 'archive.ts');
    const headRefOid = runGit(worktreePath, 'rev-parse', 'HEAD').trim();
    github.answer([{ headRefName: branch, headRefOid, state: 'MERGED', closedAt: new Date().toISOString() }]);
    await openChanges(devaim);
    await findCard(devaim).getByText('Merged').waitFor();
    await findFile(devaim, 'archive.ts').click();
    await findLine(devaim, 'archive(cards);').focus();
    await devaim.page.keyboard.press('Enter');
    const editorsOnceMerged = await findEditor(devaim).count();

    fs.writeFileSync(path.join(worktreePath, 'restore.ts'), 'restore(cards);\n');
    commit(worktreePath, 'restore.ts');
    await findCard(devaim).getByText('No pull request yet').waitFor();
    await addComment(devaim, 'archive(cards);', 'Only once.');
    await findPanel(devaim).getByRole('button', { name: 'Send 1 comment to the agent' }).waitFor();

    assert.equal(editorsOnceMerged, 0);
  });
});

describe('Changes, a stack of pull requests', () => {
  it('shows the files of the one chosen only, whose comments go with an update of those above, once confirmed', async () => {
    const { devaim, github, own, screen, help } = await launchWithStack();
    await openChanges(devaim);
    const first = await readCard(devaim);

    await findPicker(devaim).click();
    await waitForFocus(findPanel(devaim).getByRole('combobox'));
    const listed = await findBranch(devaim, /./).allInnerTexts();
    await devaim.page.keyboard.press('ArrowDown');
    await devaim.page.keyboard.press('Enter');
    await findFile(devaim, 'screen.ts').click();
    const second = { card: await readCard(devaim), files: await listFiles(devaim) };
    await addComment(devaim, 'drawScreen();', 'Say what it draws.');
    await findPanel(devaim).getByRole('button', { name: 'Send 1 comment to the agent' }).click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Send 1 comment on #204 to the agent?' });
    const updated = await dialog.getByRole('listitem').allInnerTexts();
    await dialog.getByRole('button', { name: 'Send and update 2 branches' }).click();
    await findPanel(devaim).getByText('1 comment sent to the agent.').waitFor();
    await (await openSentComments(devaim)).getByText(`Merge \`dev-screen\` into \`dev-help\`, in the worktree ${help}.`).first().waitFor();

    // devaim opens on the branch chosen last.
    github.answer([]);
    await devaim.page.reload();
    await findSidebarProject(devaim, ISSUE.title).click();
    await openChanges(devaim);
    await findFile(devaim, 'screen.ts').waitFor();

    assert.deepEqual(
      { first, listed: listed.map(joinWords), second, updated: updated.map(joinWords), screen: path.basename(screen) },
      {
        first: '1 of 2 · base dev · #204 is stacked on it CI passed Approved Open on GitHub',
        listed: ['#201 The API Approved', '#204 The screen Draft'],
        second: { card: '2 of 2 · base #201 · dev-help is stacked on it Draft CI passed Open on GitHub', files: ['A Added screen.ts'] },
        updated: ['No pull request yet dev-help'],
        screen: 'screen',
      },
    );
  });

  it('shows a pull request outside the project as GitHub has it, and warns before its comments go', async () => {
    const { devaim, github, own } = await launchWithStack();
    const headRefOid = pushFromElsewhere(devaim, { branch: 'dev-mobile', file: 'mobile.ts', content: 'openApp();\n' });
    github.answer([
      { number: 201, title: 'The API', headRefName: own },
      { number: 209, title: 'The mobile app', headRefName: 'dev-mobile', baseRefName: own, headRefOid },
    ]);
    await openChanges(devaim);

    await pickBranch(devaim, '209');
    await findFile(devaim, 'mobile.ts').click();
    await findPanel(devaim)
      .getByText(/^This pull request is outside this project/)
      .waitFor();
    const files = await listFiles(devaim);
    await addComment(devaim, 'openApp();', 'Which one?');
    await findPanel(devaim).getByRole('button', { name: 'Send 1 comment to the agent' }).click();
    const dialog = devaim.page.getByRole('dialog', { name: 'Send 1 comment on #209 to the agent?' });
    await dialog.getByText(/^#209 is outside this project: it is not part of the work done here/).waitFor();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    const isKept = await findPanel(devaim).getByRole('button', { name: 'Send 1 comment to the agent' }).isVisible();
    await findPanel(devaim).getByRole('button', { name: 'Send 1 comment to the agent' }).click();
    await dialog.getByRole('button', { name: 'Send anyway' }).click();
    await (await openSentComments(devaim)).getByText('`dev-mobile` (pull request #209), which has no worktree').first().waitFor();

    assert.deepEqual({ files, isKept }, { files: ['A Added mobile.ts'], isKept: true });
  });

  it('moves nothing on screen when GitHub answers, nor a line of the open dropdown', async () => {
    const { devaim } = await launchWithStack();
    const release = await holdMainProcessCalls(devaim.app, 'fetchPullRequests');
    const readPlaces = async () => ({
      views: await readTop(findPanel(devaim).getByRole('radiogroup')),
      lines: await Promise.all(['201', 'screen', 'help'].map((_, index) => readTop(findBranch(devaim, /./).nth(index)))),
    });
    await devaim.page.getByRole('tab', { name: 'Changes' }).click();
    await findPicker(devaim).click();
    await findBranch(devaim, 'dev-screen').waitFor();
    const whileRead = await readPlaces();

    await release();
    await findBranch(devaim, '#204').waitFor();
    const onceRead = await readPlaces();
    await devaim.page.keyboard.press('Escape');
    await findPicker(devaim).click();

    assert.deepEqual(
      { onceRead, tabs: await findPanel(devaim).getByRole('dialog').getByRole('tab').count() },
      { onceRead: whileRead, tabs: 2 },
    );
  });

  it('is shut by the keyboard with the focus on its button, and leaves the window in reach', async () => {
    const { devaim } = await launchWithStack();
    await openChanges(devaim);
    await findPicker(devaim).focus();
    await devaim.page.keyboard.press('ArrowDown');
    await waitForFocus(findPanel(devaim).getByRole('combobox'));

    await devaim.page.keyboard.press('Escape');
    await waitForFocus(findPicker(devaim));
    await devaim.page.keyboard.press('Enter');
    await waitForFocus(findPanel(devaim).getByRole('combobox'));
    const { height = 0 } = (await findPanel(devaim).boundingBox()) ?? {};
    await findPanel(devaim).click({ position: { x: 20, y: height - 20 } });

    assert.equal(await findPanel(devaim).getByRole('dialog').count(), 0);
  });
});

// A project whose branch has a pull request, with two branches stacked on it: the screen, which has one too, and the help.
async function launchWithStack() {
  const github = createGithubAnswer();
  const devaim = await launchWithProject(github.environment);
  const { worktreePath, branch: own } = devaim.fetchProject(ISSUE.number);
  const addFile = (folder: string, name: string, content: string) => {
    fs.writeFileSync(path.join(folder, name), content);
    commit(folder, name);
  };
  addFile(worktreePath, 'api.ts', 'answer();\n');
  const screen = addWorktree(devaim, 'screen', own);
  addFile(screen, 'screen.ts', 'drawScreen();\n');
  const help = addWorktree(devaim, 'help', 'dev-screen');
  addFile(help, 'help.md', 'Help\n');
  writeBranches(devaim, [
    { branch: 'dev-screen', worktreePath: screen },
    { branch: 'dev-help', worktreePath: help },
  ]);
  await waitUntil(() => Promise.resolve(devaim.fetchProject(ISSUE.number).branches?.length === 2));
  github.answer([
    { number: 201, title: 'The API', headRefName: own },
    { number: 204, title: 'The screen', headRefName: 'dev-screen', baseRefName: own, isDraft: true, reviewDecision: null },
  ]);
  return { devaim, github, own, screen, help };
}

// A commit that another computer pushed on a branch, which this one does not have.
function pushFromElsewhere(devaim: DevaimSession, { branch, file, content }: { branch: string; file: string; content: string }): string {
  const { worktreePath } = devaim.fetchProject(ISSUE.number);
  runGit(worktreePath, 'push', '-q', 'origin', 'HEAD');
  const elsewhere = path.join(createTemporaryDirectory(), 'elsewhere');
  const start = runGit(worktreePath, 'branch', '--show-current').trim();
  runGit(worktreePath, 'clone', '-q', '-b', start, runGit(worktreePath, 'remote', 'get-url', 'origin').trim(), elsewhere);
  fs.writeFileSync(path.join(elsewhere, file), content);
  commit(elsewhere, file);
  runGit(elsewhere, 'push', '-q', 'origin', `HEAD:${branch}`);
  return runGit(elsewhere, 'rev-parse', 'HEAD').trim();
}

const joinWords = (words: string) => words.replaceAll(/\s+/g, ' ').trim();
const readCard = async (devaim: DevaimSession) => joinWords(await findCard(devaim).innerText());
const readTop = (element: Locator) => element.evaluate((node) => Math.round(node.getBoundingClientRect().top));

// GitHub, which has no pull request until answer() gives some, each open and passed by its CI unless told otherwise.
function createGithubAnswer() {
  const filePath = path.join(createTemporaryDirectory(), 'pull-requests.json');
  const [pullRequest] = JSON.parse(fs.readFileSync(PULL_REQUESTS_FIXTURE, 'utf8')) as object[];
  const answer = (pullRequests: Array<Record<string, unknown> & { number?: number }>) => {
    const answered = pullRequests.map(({ number = 201, ...changes }) => {
      return { ...pullRequest, title: 'feat: archive', number, url: `https://github.com/acme/demo/pull/${number}`, ...changes };
    });
    fs.writeFileSync(filePath, JSON.stringify(answered));
  };
  answer([]);
  return { answer, environment: { DEVAIM_FAKE_GH_PULL_REQUESTS: filePath } };
}

async function launchWithProject(environment: Record<string, string> = {}): Promise<DevaimSession> {
  const devaim = await launchDevaim({ environment });
  after(() => devaim.close());
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: ISSUE.title, typeLabel: 'domain.projectTypes.feature.label' });
  return devaim;
}

// Opens the tab, on the files given, or on those of the worktree of the project. It waits for the first read of GitHub: the pull
// request then takes its room, and moves what is under the pointer.
async function openChanges(devaim: DevaimSession, files?: ChangedFile[]): Promise<void> {
  if (files) await answerEachRead(devaim, 'fetchChanges', listing(files));
  await devaim.page.getByRole('tab', { name: 'Changes' }).click();
  await findRefresh(devaim).and(devaim.page.locator(':not([aria-disabled])')).waitFor();
}

// The answer of a read that finds these files, not committed yet.
function listing(files: ChangedFile[]): { value: BranchChanges } {
  return { value: generateBranchChanges({ uncommitted: files }) };
}

// The tab reads again and again: each read gets the same answer, for longer than a test runs.
async function answerEachRead(
  devaim: DevaimSession,
  method: 'fetchChanges' | 'fetchDiff',
  answer: { value: unknown } | { error: string },
): Promise<void> {
  await answerMainProcessCalls(
    devaim.app,
    method,
    Array.from({ length: 50 }, () => answer),
  );
}

// Waits for a whole read of the files that starts from now on, with what the window draws from it.
async function waitForNextRead(devaim: DevaimSession): Promise<void> {
  const countReads = await countMainProcessCalls(devaim.app, 'fetchChanges');
  await waitUntil(async () => (await countReads()) > 0);
  await new Promise((resolve) => setTimeout(resolve, 500));
}

async function countReadsDuring(countReads: () => Promise<number>, durationMs: number): Promise<number> {
  const before = await countReads();
  await new Promise((resolve) => setTimeout(resolve, durationMs));
  return (await countReads()) - before;
}

function findPanel(devaim: DevaimSession): Locator {
  return devaim.page.getByRole('tabpanel', { name: 'Changes' });
}

function findRefresh(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('button', { name: 'Refresh' });
}

function findPicker(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('button', { name: /^Pull request or branch/ });
}

// A line of the open dropdown.
function findBranch(devaim: DevaimSession, name: string | RegExp): Locator {
  return findPanel(devaim).getByRole('option').filter({ hasText: name });
}

// Chooses a branch by what the user types in the search: a number, a title or a name.
async function pickBranch(devaim: DevaimSession, search: string): Promise<void> {
  await findPicker(devaim).click();
  await waitForFocus(findPanel(devaim).getByRole('combobox'));
  await devaim.page.keyboard.type(search);
  await findBranch(devaim, search).waitFor();
  await devaim.page.keyboard.press('Enter');
  await findPanel(devaim).getByRole('dialog').waitFor({ state: 'detached' });
}

function findAlert(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('alert').filter({ visible: true });
}

function findCard(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('group', { name: 'Pull request' });
}

function findDiff(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('grid', { name: /^Diff of/ });
}

// The line of the diff that has these words.
function findLine(devaim: DevaimSession, words: string): Locator {
  return findDiff(devaim).locator('[data-line]').filter({ hasText: words });
}

function findCommentRow(devaim: DevaimSession): Locator {
  return findDiff(devaim).locator('[data-comment]');
}

function findEditor(devaim: DevaimSession): Locator {
  return findDiff(devaim).getByRole('textbox');
}

function findAgentOutput(devaim: DevaimSession): Locator {
  return devaim.page.getByRole('tabpanel', { name: 'Agent' });
}

// Unfolds the message that gave the comments to the agent, and gives where it is.
async function openSentComments(devaim: DevaimSession): Promise<Locator> {
  await findAgentOutput(devaim).getByText('Your comments on the changes').click();
  return findAgentOutput(devaim);
}

// Comments a line with the keyboard.
async function addComment(devaim: DevaimSession, line: string, words: string): Promise<void> {
  await findLine(devaim, line).focus();
  await devaim.page.keyboard.press('Enter');
  await waitForFocus(findEditor(devaim));
  await devaim.page.keyboard.type(words);
  await devaim.page.keyboard.press('Control+Enter');
  await findDiff(devaim).getByRole('article').getByText(words).waitFor();
}

// Whether the first one is drawn right under the second one.
async function isUnder(lower: Locator, upper: Locator): Promise<boolean> {
  const [below, above] = [await lower.boundingBox(), await upper.boundingBox()];
  return below !== null && above !== null && Math.abs(below.y - (above.y + above.height)) < 1;
}

// The first lines and the comments, in the order that a screen reader reads them.
function readLinesAndComments(
  nodes: Array<{ nodeId: string; childIds?: string[]; role?: { value?: unknown }; name?: { value?: unknown } }>,
): string[] {
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const read: string[] = [];
  const visit = (node: (typeof nodes)[number] | undefined) => {
    if (!node) return;
    const words = node.role?.value === 'StaticText' ? String(node.name?.value) : '';
    const line = /^const (line\d+) =/.exec(words)?.[1];
    if (line ?? words.startsWith('Under')) read.push(line ?? words);
    for (const childId of node.childIds ?? []) visit(byId.get(childId));
  };
  visit(nodes[0]);
  return read.slice(0, 9);
}

// Each line of the diff on screen: its numbers before and after the change, its sign, then its text.
function listLines(devaim: DevaimSession): Promise<string[]> {
  return findDiff(devaim)
    .getByRole('row')
    .evaluateAll((rows) =>
      rows.map((row) => {
        const [before, after, sign, text] = [...row.children].map((cell) => cell.textContent.replace(/\n$/, ''));
        return `${before}|${after}|${sign}| ${text}`;
      }),
    );
}

// The diff of a new file with this many lines.
function buildAddedLines(count: number): string {
  return `@@ -0,0 +1,${count} @@\n${Array.from({ length: count }, (_, index) => `+line ${index + 1}\n`).join('')}`;
}

async function chooseView(devaim: DevaimSession, name: string): Promise<void> {
  await findPanel(devaim).getByRole('radio', { name }).click();
}

function readView(devaim: DevaimSession): Promise<string> {
  return findPanel(devaim)
    .getByRole('radio', { checked: true })
    .evaluate((radio) => radio.parentElement?.textContent.trim() ?? '');
}

function findCommits(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('list', { name: /^Commits/ });
}

function findFiles(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('group', { name: 'Changed files' });
}

// Each group of files as its title, its count and its files, with the lines that git counts.
function listGroups(devaim: DevaimSession): Promise<string[]> {
  return findFiles(devaim)
    .getByRole('tree')
    .evaluateAll((lists) =>
      lists.map((list) => {
        const title = document.getElementById(list.getAttribute('aria-labelledby') ?? '');
        const files = [...list.querySelectorAll('[role="treeitem"]:not([aria-expanded])')].map((button) =>
          [...button.children]
            .slice(1)
            .map((part) => part.textContent.trim())
            .join(' '),
        );
        return `${[...(title?.childNodes ?? [])]
          .map((part) => part.textContent?.trim())
          .filter(Boolean)
          .join(' ')}: ${files.join(', ')}`;
      }),
    );
}

function findFile(devaim: DevaimSession, filePath: string): Locator {
  return findFiles(devaim).getByTitle(filePath, { exact: true });
}

// Each file of the list: its letter, what the letter means, then its path.
function listFiles(devaim: DevaimSession): Promise<string[]> {
  return findFiles(devaim)
    .getByRole('treeitem')
    .evaluateAll((buttons) =>
      buttons
        .filter((button) => !button.hasAttribute('aria-expanded'))
        .map((button) => {
          const [letter] = button.children;
          return `${letter?.textContent} ${letter?.getAttribute('title')} ${button.getAttribute('title')}`;
        }),
    );
}

function readSelection(devaim: DevaimSession): Promise<string> {
  return devaim.page.evaluate(() => String(document.getSelection()).trim());
}

// Where the first and the last characters of a path are drawn, against each other and against the box of the path.
function readPlaceOfEnds(
  devaim: DevaimSession,
  filePath: string,
): Promise<{ isInOrder: boolean; isStartShown: boolean; isEndShown: boolean }> {
  return findFile(devaim, filePath).evaluate((button) => {
    const box = button.children[1];
    const words = box && document.createTreeWalker(box, NodeFilter.SHOW_TEXT).nextNode();
    if (!box || !words?.textContent) throw new Error('The file shows no path.');
    const placeOf = (index: number) => {
      const range = document.createRange();
      range.setStart(words, index);
      range.setEnd(words, index + 1);
      return range.getBoundingClientRect();
    };
    const [first, last, frame] = [placeOf(0), placeOf(words.textContent.length - 1), box.getBoundingClientRect()];
    const isShown = (place: DOMRect) => place.left >= frame.left - 1 && place.right <= frame.right + 1;
    return { isInOrder: first.left < last.left, isStartShown: isShown(first), isEndShown: isShown(last) };
  });
}

function commit(worktreePath: string, filePath: string, subject = filePath): void {
  runGit(worktreePath, 'add', filePath);
  runGit(worktreePath, '-c', 'user.name=Agent', '-c', 'user.email=agent@example.com', 'commit', '--no-verify', '-m', subject);
}

function addWorktree(devaim: DevaimSession, name: string, start = 'origin/dev'): string {
  const worktreePath = path.join(path.dirname(devaim.fetchProject(ISSUE.number).worktreePath), name);
  runGit(devaim.repoPath, 'worktree', 'add', '--no-track', '-b', `dev-${name}`, worktreePath, start);
  return worktreePath;
}

// Writes .devaim/branches.json as the agent does.
function writeBranches(devaim: DevaimSession, branches: Array<{ branch: string; worktreePath: string }>): void {
  const { worktreePath } = devaim.fetchProject(ISSUE.number);
  fs.writeFileSync(path.join(worktreePath, '.devaim', 'branches.json'), JSON.stringify({ branches }));
}
