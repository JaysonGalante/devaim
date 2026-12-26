import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { type DevaimSession, launchDevaim } from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import {
  confirmNewProject,
  createProjectFromTitle,
  findSidebarProject,
  nameWork,
  openNewProjectModels,
  startNewProject,
} from './support/project-steps.ts';
import { openSettingsSection } from './support/settings-steps.ts';
import { waitForFocus } from './support/wait-until.ts';

const CSV_TITLE = 'CSV import ignores the row limit';
const ARCHIVE_TITLE = 'Bulk archive of board cards';

describe('the dialog of a new project', () => {
  it('goes from an issue to its project with the keyboard alone', async () => {
    const devaim = await openDialog();
    const { page } = devaim;
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('option', { name: /^Bulk archive/ }).waitFor();

    await page.keyboard.type('board');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await dialog.getByRole('heading', { name: ARCHIVE_TITLE }).waitFor();
    const suggested = await waitForFocus(dialog.getByRole('radio', { name: 'Feature implementation' }));
    await page.keyboard.press('4');
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'detached' });

    await page.getByRole('region', { name: ARCHIVE_TITLE }).waitFor();
    assert.deepEqual({ suggested, type: devaim.fetchProject(103).type }, { suggested: true, type: 'free' });
  });

  it('starts at once with Ctrl+Enter, with the type that the issue suggests', async () => {
    const devaim = await openDialog();
    const { page } = devaim;
    await page.getByRole('option', { name: new RegExp(`^${CSV_TITLE}`) }).waitFor();

    await page.keyboard.press('Control+Enter');

    await page.getByRole('region', { name: CSV_TITLE }).waitFor();
    const { type, branch } = devaim.fetchProject(101);
    assert.deepEqual({ type, branch }, { type: 'bug', branch: 'dev-101-fix-csv-import-ignores-row-limit' });
  });

  it('asks for the type when the issue suggests none, even with Ctrl+Enter', async () => {
    const devaim = await openDialog();
    const dialog = devaim.page.getByRole('dialog');

    await findField(devaim).fill('https://trello.com/c/Rem1');
    await devaim.page.keyboard.press('Control+Enter');

    await dialog.getByRole('heading', { name: 'Weekly reminders by team lead' }).waitFor();
    await dialog.getByText('Pick a kind of project to continue.').waitFor();
    assert.deepEqual(
      { checked: await dialog.getByRole('radio', { checked: true }).count(), isDisabled: await findCreateButton(devaim).isDisabled() },
      { checked: 0, isDisabled: true },
    );
  });

  it('starts each issue with its own branch, and finds the choices of the user again when they come back', async () => {
    const devaim = await openDialog();
    const { page } = devaim;
    const dialog = page.getByRole('dialog');
    await nameWork(devaim, '#101');
    await dialog.getByRole('heading', { name: CSV_TITLE }).waitFor();
    await dialog.getByRole('radio', { name: 'Free project' }).check();
    await fillBranch(devaim, 'dev-101-my-own-name');
    await dialog.getByRole('button', { name: 'Back' }).click();
    const typedBefore = await findField(devaim).inputValue();

    await nameWork(devaim, '#103');
    await dialog.getByRole('heading', { name: ARCHIVE_TITLE }).waitFor();
    const other = await readBranch(devaim);
    await dialog.getByRole('radio', { name: 'Feature implementation' }).focus();
    await page.keyboard.press('Backspace');
    await nameWork(devaim, '#101');
    await dialog.getByRole('heading', { name: CSV_TITLE }).waitFor();

    assert.deepEqual(
      {
        typedBefore,
        other,
        back: await readBranch(devaim),
        isFreeAgain: await dialog.getByRole('radio', { name: 'Free project' }).isChecked(),
      },
      { typedBefore: '#101', other: 'Branch: dev-103-bulk-archive-board-cards', back: 'Branch: dev-101-my-own-name', isFreeAgain: true },
    );
  });

  it('starts at the branch when it is the base branch, and creates nothing on it', async () => {
    const devaim = await openDialog();
    const dialog = devaim.page.getByRole('dialog');

    await nameWork(devaim, '!!!');

    await dialog.getByText('Pick a branch other than dev.').filter({ visible: true }).waitFor();
    const branch = dialog.getByRole('textbox', { name: 'Branch' });
    assert.deepEqual(
      { isFocused: await waitForFocus(branch), branch: await branch.inputValue(), isDisabled: await findCreateButton(devaim).isDisabled() },
      { isFocused: true, branch: 'dev', isDisabled: true },
    );
  });

  it('does not run through both steps, or erase the title, when a key is held down', async () => {
    const devaim = await openDialog();
    const { page } = devaim;
    const dialog = page.getByRole('dialog');
    const countCreations = await countMainProcessCalls(devaim.app, 'createProject');
    await findField(devaim).fill('Held down');

    // Playwright repeats a key that is already down.
    for (let press = 0; press < 5; press += 1) await page.keyboard.down('Enter');
    await dialog.getByRole('heading', { name: 'Held down' }).waitFor();
    for (let press = 0; press < 5; press += 1) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    const isConfirming = await findCreateButton(devaim).isEnabled();
    for (let press = 0; press < 5; press += 1) await page.keyboard.down('Backspace');
    await findField(devaim).waitFor();
    for (let press = 0; press < 5; press += 1) await page.keyboard.down('Backspace');
    await page.keyboard.up('Backspace');

    assert.deepEqual(
      { isConfirming, creations: await countCreations(), typed: await findField(devaim).inputValue() },
      { isConfirming: true, creations: 0, typed: 'Held down' },
    );
  });

  it('says why an issue cannot be read, and keeps what the user typed', async () => {
    const devaim = await openDialog();
    await answerMainProcessCalls(devaim.app, 'fetchIssuePreview', [{ error: 'Could not resolve to an issue' }]);

    await nameWork(devaim, '#99999');

    await devaim.page.getByRole('dialog').getByRole('alert').getByText('Could not resolve to an issue').waitFor();
    assert.deepEqual(
      { typed: await findField(devaim).inputValue(), isFocused: await waitForFocus(findField(devaim)) },
      { typed: '#99999', isFocused: true },
    );
  });

  it('stays open on Escape while devaim creates the project, then shows it', async () => {
    const devaim = await openDialog();
    const { page } = devaim;
    const dialog = page.getByRole('dialog');
    const release = await holdMainProcessCalls(devaim.app, 'createProject');
    await nameWork(devaim, 'Held project');
    await dialog.getByRole('heading', { name: 'Held project' }).waitFor();
    await page.keyboard.press('Enter');
    await dialog.getByRole('button', { name: 'Creating the worktree…' }).waitFor();

    for (let press = 0; press < 3; press += 1) await page.keyboard.press('Escape');
    const isOpen = await dialog.isVisible();
    await release();

    await page.getByRole('region', { name: 'Held project' }).waitFor();
    await findSidebarProject(devaim, 'Held project').waitFor();
    assert.equal(isOpen, true);
  });

  it('brings into view why a project was not created, with the focus still on the button', async () => {
    const devaim = await openDialog();
    const dialog = devaim.page.getByRole('dialog');
    // The smallest window that devaim allows, with a panel open: the content of the dialog is longer than the dialog.
    await devaim.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(980, 620));
    await answerMainProcessCalls(devaim.app, 'createProject', [{ error: 'fatal: could not fetch origin' }]);
    await nameWork(devaim, 'Failing project');
    await dialog.getByRole('heading', { name: 'Failing project' }).waitFor();
    await dialog.getByRole('button', { name: /^Agent/ }).click();
    await dialog.getByRole('combobox', { name: 'Model' }).waitFor();

    await findCreateButton(devaim).click();

    const alert = dialog.getByRole('alert').filter({ hasText: 'could not fetch origin' });
    await alert.waitFor();
    await devaim.page.waitForFunction(isInView, await alert.elementHandle(), { polling: 100 });
    assert.equal(await waitForFocus(findCreateButton(devaim)), true);
  });

  it('offers the model of the last project in the next one and in Settings', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const models = await openNewProjectModels(devaim);
    await models.locator('option', { hasText: 'GPT-5' }).waitFor({ state: 'attached' });
    await models.selectOption('openai/gpt-5');
    await confirmNewProject(devaim);

    const next = await (await openNewProjectModels(devaim)).inputValue();
    await devaim.page.keyboard.press('Escape');
    await devaim.page.getByRole('dialog').waitFor({ state: 'detached' });
    await openSettingsSection(devaim, 'Language and agents');

    const inSettings = devaim.page.getByRole('combobox', { name: 'Model' }).filter({ visible: true });
    assert.deepEqual({ next, inSettings: await inSettings.inputValue() }, { next: 'openai/gpt-5', inSettings: 'openai/gpt-5' });
  });

  it('offers a title, and the settings of the accounts, to a user who connected nothing yet', async () => {
    const devaim = await openDialog({ environment: { DEVAIM_FAKE_GH_SIGNED_OUT: '1', TRELLO_TOKEN: '' } });
    const dialog = devaim.page.getByRole('dialog');
    await dialog.getByText('Type a title to start right away, or connect GitHub or Trello to pick your issues here.').waitFor();
    const rows = await dialog.getByRole('option').allInnerTexts();

    await dialog.getByRole('button', { name: 'Open Settings' }).click();
    await devaim.page.getByRole('heading', { name: 'Accounts', exact: true }).waitFor();
    await createFromSettings(devaim);

    await devaim.page.getByRole('region', { name: 'First project' }).waitFor();
    assert.deepEqual(rows, ['Create a project from a title…']);
  });
});

async function openDialog(options: Parameters<typeof launchDevaim>[0] = {}): Promise<DevaimSession> {
  const devaim = await launchDevaim(options);
  after(() => devaim.close());
  await startNewProject(devaim);
  return devaim;
}

async function createFromSettings(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromTitle(devaim, { title: 'First project' });
}

function findField({ page, t }: DevaimSession): Locator {
  return page.getByRole('dialog').getByRole('combobox', { name: t('projects.newProject.workField') });
}

function findCreateButton({ page }: DevaimSession): Locator {
  return page.getByRole('dialog').getByRole('button', { name: 'Create project' });
}

function findBranchPill({ page }: DevaimSession): Locator {
  return page.getByRole('dialog').getByRole('button', { name: /^Branch/ });
}

function readBranch(devaim: DevaimSession): Promise<string | null> {
  return findBranchPill(devaim).getAttribute('aria-label');
}

async function fillBranch(devaim: DevaimSession, branch: string): Promise<void> {
  await findBranchPill(devaim).click();
  await devaim.page.getByRole('dialog').getByRole('textbox', { name: 'Branch' }).fill(branch);
}

// Whether the middle of the element is what the user sees there: nothing covers it, and it is inside the window.
function isInView(element: unknown): boolean {
  if (!(element instanceof HTMLElement)) return false;
  const { left, top, height } = element.getBoundingClientRect();
  return element.contains(document.elementFromPoint(left + 4, top + height / 2));
}
