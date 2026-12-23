import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { ChangedFile } from '#shared/contract';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { runGit } from '#test-support/temporary.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim } from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from './support/project-steps.ts';
import { waitUntil } from './support/wait-until.ts';

const ISSUE = { number: 103, title: 'Bulk archive of board cards' };
// A little more than the time between two reads of the files.
const READ_INTERVAL_MS = 5500;
const LONG_TEXT = Array.from({ length: 200 }, (_, index) => `const line${index} = ${index};`).join('\n');

describe('Changes', () => {
  it('reads the files as the tab shows, then again and again, but not while it is hidden', async () => {
    const devaim = await launchWithProject();
    const countReads = await countMainProcessCalls(devaim.app, 'listChanges');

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
    await findDiff(devaim).getByText('The working tree is clean.').waitFor();
    const summaryBefore = await findPanel(devaim).getByText('No change', { exact: true }).isVisible();

    fs.appendFileSync(path.join(worktreePath, 'old.ts'), '// A line of the agent\n');
    fs.writeFileSync(path.join(worktreePath, 'new.ts'), 'export const isNew = true;\n');
    await findRefresh(devaim).click();
    await findFile(devaim, 'old.ts').click();
    await findDiff(devaim).getByText('+// A line of the agent').waitFor();
    const diffOfOld = await findDiff(devaim).textContent();
    await findFile(devaim, 'new.ts').click();
    await findDiff(devaim).getByText('+export const isNew = true;').waitFor();

    assert.deepEqual(
      {
        summaryBefore,
        summary: await findPanel(devaim).getByText('2 changed files', { exact: true }).isVisible(),
        files: await listFiles(devaim),
        hasOldHeader: diffOfOld?.startsWith('diff --git a/old.ts b/old.ts\n'),
        hasOldLine: (await findDiff(devaim).textContent())?.includes('A line of the agent'),
      },
      {
        summaryBefore: true,
        summary: true,
        files: ['M Modified old.ts', 'U New new.ts'],
        hasOldHeader: true,
        hasOldLine: false,
      },
    );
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
      'D Deleted deleted.ts',
      'R Renamed renamed.ts',
      'C Copied copied.ts',
      'T T other.ts',
    ]);
  });

  it('drops the diff of a file once committed, and shows it again when the file changes again', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    for (const name of ['kept.ts', 'one.ts']) fs.writeFileSync(path.join(worktreePath, name), 'first\n');
    await openChanges(devaim);
    await findFile(devaim, 'one.ts').click();
    await findDiff(devaim).getByText('+first').waitFor();

    commit(worktreePath, 'one.ts');
    await findRefresh(devaim).click();
    await findFile(devaim, 'one.ts').waitFor({ state: 'detached' });
    const onceCommitted = await findDiff(devaim).textContent();
    fs.writeFileSync(path.join(worktreePath, 'one.ts'), 'second\n');
    await findRefresh(devaim).click();
    await findDiff(devaim).getByText('+second').waitFor();

    assert.deepEqual(
      { onceCommitted, files: await listFiles(devaim) },
      { onceCommitted: '', files: ['M Modified one.ts', 'U New kept.ts'] },
    );
  });

  it('stays where the user is in the diff when the agent stages the file', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    fs.writeFileSync(path.join(worktreePath, 'long.ts'), LONG_TEXT);
    await openChanges(devaim);
    await findFile(devaim, 'long.ts').click();
    await findDiff(devaim).getByText('+const line0 = 0;').waitFor();
    await findDiff(devaim).evaluate((diff) => {
      diff.scrollTop = 600;
    });

    runGit(worktreePath, 'add', 'long.ts');
    await findRefresh(devaim).click();
    await findDiff(devaim).getByText('diff --git a/long.ts b/long.ts').waitFor();

    assert.deepEqual(
      { files: await listFiles(devaim), scrollTop: await findDiff(devaim).evaluate((diff) => diff.scrollTop) },
      { files: ['A Added long.ts'], scrollTop: 600 },
    );
  });

  it('cuts a long diff, and says how much is left', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [generateChangedFile({ path: 'long.ts' })]);
    await answerEachRead(devaim, 'fetchDiff', { value: Array.from({ length: 4500 }, (_, index) => `+line ${index + 1}`).join('\n') });

    await findFile(devaim, 'long.ts').click();
    await findDiff(devaim).getByText('+line 4000', { exact: true }).waitFor();

    assert.equal((await findDiff(devaim).textContent())?.split('\n').slice(3999).join('|'), '+line 4000|… 500 more lines');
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
    const picker = findPicker(devaim);
    await picker.waitFor();

    await picker.selectOption(side);
    await findFile(devaim, 'side.ts').click();
    await findDiff(devaim).getByText('+export const side = 1;').waitFor();

    assert.deepEqual(
      { branches: await picker.locator('option').allTextContents(), files: await listFiles(devaim) },
      { branches: [branch, 'dev-side', 'dev-twice (one)', 'dev-twice (two)'], files: ['U New side.ts'] },
    );
  });

  it('goes back to the branch of the project once the branch shown leaves its list', async () => {
    const devaim = await launchWithProject();
    const { worktreePath } = devaim.fetchProject(ISSUE.number);
    fs.writeFileSync(path.join(worktreePath, 'own.ts'), 'own\n');
    await openChanges(devaim);
    writeBranches(devaim, [{ branch: 'dev-gone', worktreePath: '/worktrees/gone' }]);
    await findPicker(devaim).selectOption('/worktrees/gone');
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
    await findDiff(devaim).getByText('The working tree is clean.').waitFor();
    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('main').getByRole('button', { name: 'Move', exact: true }).click();
    const dialog = devaim.page.getByRole('dialog');
    await dialog.getByLabel('Branch', { exact: true }).fill('dev-103-moved');
    await dialog.getByRole('button', { name: 'Move project', exact: true }).click();
    // The project shows afresh, on its first tab.
    await devaim.page.getByRole('region', { name: ISSUE.title }).getByText('dev-103-moved', { exact: true }).waitFor();
    await devaim.page.getByRole('tab', { name: 'Issue', exact: true, selected: true }).waitFor();
    const countReads = await countMainProcessCalls(devaim.app, 'listChanges');

    assert.equal(await countReadsDuring(countReads, READ_INTERVAL_MS), 0);
  });

  it('reads nothing for a project once deleted', async () => {
    const devaim = await launchWithProject();
    await openChanges(devaim, [generateChangedFile({ path: 'one.ts' })]);
    await findFile(devaim, 'one.ts').waitFor();
    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('main').getByRole('button', { name: 'Delete', exact: true }).click();
    await devaim.page.getByRole('heading', { name: ISSUE.title }).waitFor({ state: 'detached' });
    const countReads = await countMainProcessCalls(devaim.app, 'listChanges');

    assert.equal(await countReadsDuring(countReads, READ_INTERVAL_MS), 0);
  });
});

async function launchWithProject(): Promise<DevaimSession> {
  const devaim = await launchDevaim();
  after(() => devaim.close());
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: ISSUE.title, typeLabel: 'domain.projectTypes.feature.label' });
  return devaim;
}

// Opens the tab, on the files given, or on those of the worktree of the project.
async function openChanges(devaim: DevaimSession, files?: ChangedFile[]): Promise<void> {
  if (files) await answerEachRead(devaim, 'listChanges', { value: files });
  await devaim.page.getByRole('tab', { name: 'Changes' }).click();
}

// The tab reads again and again: each read gets the same answer, for longer than a test runs.
async function answerEachRead(devaim: DevaimSession, method: 'listChanges' | 'fetchDiff', answer: { value: unknown }): Promise<void> {
  await answerMainProcessCalls(
    devaim.app,
    method,
    Array.from({ length: 50 }, () => answer),
  );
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
  return findPanel(devaim).getByRole('combobox', { name: 'Branch' });
}

function findAlert(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByRole('alert').filter({ visible: true });
}

function findDiff(devaim: DevaimSession): Locator {
  return findPanel(devaim).getByLabel('Diff', { exact: true });
}

function findFile(devaim: DevaimSession, filePath: string): Locator {
  return findPanel(devaim).getByRole('list', { name: 'Changed files' }).getByTitle(filePath, { exact: true });
}

// Each file of the list: its letter, what the letter means, then its path.
function listFiles(devaim: DevaimSession): Promise<string[]> {
  return findPanel(devaim)
    .getByRole('list', { name: 'Changed files' })
    .getByRole('button')
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const [letter, filePath] = button.children;
        return `${letter?.textContent} ${letter?.getAttribute('title')} ${filePath?.textContent}`;
      }),
    );
}

function commit(worktreePath: string, filePath: string): void {
  runGit(worktreePath, 'add', filePath);
  runGit(worktreePath, '-c', 'user.name=Agent', '-c', 'user.email=agent@example.com', 'commit', '--no-verify', '-m', filePath);
}

function addWorktree(devaim: DevaimSession, name: string): string {
  const worktreePath = path.join(path.dirname(devaim.fetchProject(ISSUE.number).worktreePath), name);
  runGit(devaim.repoPath, 'worktree', 'add', '--no-track', '-b', `dev-${name}`, worktreePath, 'origin/dev');
  return worktreePath;
}

// Writes .devaim/branches.json as the agent does.
function writeBranches(devaim: DevaimSession, branches: Array<{ branch: string; worktreePath: string }>): void {
  const { worktreePath } = devaim.fetchProject(ISSUE.number);
  fs.writeFileSync(path.join(worktreePath, '.devaim', 'branches.json'), JSON.stringify({ branches }));
}
