import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { MoveProjectResult } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { itParam } from '#test-support/it-param.ts';
import {
  type DevaimSession,
  answerNextConfirmation,
  holdNextConfirmation,
  launchDevaim,
  listOpenedPaths,
  listOpenedUrls,
  listShownConfirmations,
  releaseConfirmation,
} from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import { createProjectFromAssignedIssue, createProjectFromTitle, findSidebarProject, startNewProject } from './support/project-steps.ts';
import { waitForFocus, waitUntil } from './support/wait-until.ts';

const TITLE = 'Spike on the cache layer';
const OTHER_TITLE = 'Tidy the release notes';
const BUG_TITLE = 'CSV import ignores the row limit';
const AGENT_OUTPUT = 'Looking at the code paths that send the invitations…';
const RESTART_HINT = 'The agent settings changed. Restart the agent to apply them: the conversation continues.';
const SETUP_FAILED = 'The setup failed. Read the Setup tab, then retry.';
const SAVE_ERROR = 'EACCES: projects.json';
// A setup that goes on until endSetup() gives its exit code.
const HELD_SETUP = 'until [ -f "$HOME/setup-ends" ]; do sleep 0.1; done; exit "$(cat "$HOME/setup-ends")"';
type TerminalName = 'Agent' | 'Setup' | 'Shell';

describe('project workspace', () => {
  describe('header', () => {
    it('opens the issue in the browser, and the folder of the project', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createBugProject(devaim);
      const workspace = findWorkspace(devaim, BUG_TITLE);

      await workspace.getByRole('button', { name: '#101' }).click();
      await workspace.getByRole('button', { name: 'Open folder' }).click();
      await waitUntil(async () => (await listOpenedPaths(devaim.app)).length > 0);

      const { issue, worktreePath } = devaim.fetchProject(101);
      assert.deepEqual(
        { urls: await listOpenedUrls(devaim.app), paths: await listOpenedPaths(devaim.app), alerts: await listAlerts(workspace) },
        { urls: [issue.url], paths: [worktreePath], alerts: [] },
      );
    });

    it('says why the folder of the project does not open', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProject(devaim, TITLE);
      const { worktreePath } = devaim.fetchProjectByTitle(TITLE);
      fs.rmSync(worktreePath, { recursive: true });

      await findWorkspace(devaim, TITLE).getByRole('button', { name: 'Open folder' }).click();

      // The Changes tab says the same of the folder, in an alert of its own.
      const alert = findWorkspace(devaim, TITLE)
        .getByRole('alert')
        .filter({ has: devaim.page.getByRole('button', { name: 'Dismiss' }) });
      await alert.getByText(`The worktree ${worktreePath} no longer exists on disk.`).waitFor();
      assert.deepEqual(await listOpenedPaths(devaim.app), []);
    });

    it('puts auto mode and the model back when they cannot be saved, and says why until a change works', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProject(devaim, TITLE);
      const workspace = findWorkspace(devaim, TITLE);
      const autoMode = workspace.getByRole('switch', { name: 'Auto mode' });
      const model = workspace.getByRole('combobox', { name: 'Model' });
      await model.getByRole('option', { name: 'GPT-5' }).waitFor({ state: 'attached' });
      await answerMainProcessCalls(devaim.app, 'updateProject', [{ error: SAVE_ERROR }, { error: SAVE_ERROR }]);

      await autoMode.click();
      await workspace.getByRole('alert').getByText(SAVE_ERROR).waitFor();
      await model.selectOption('openai/gpt-5');
      await waitUntil(async () => (await model.inputValue()) === '');
      const afterFailures = { autoMode: await autoMode.isChecked(), model: await model.inputValue(), alerts: await listAlerts(workspace) };
      await model.selectOption('openai/gpt-5');
      await waitUntil(() => devaim.fetchProjectByTitle(TITLE).model !== null);
      await waitUntil(async () => (await listAlerts(workspace)).length === 0);

      assert.deepEqual(
        {
          afterFailures,
          model: await model.inputValue(),
          saved: devaim.fetchProjectByTitle(TITLE).model,
          alerts: await listAlerts(workspace),
        },
        {
          afterFailures: { autoMode: false, model: '', alerts: [`${SAVE_ERROR}Dismiss`] },
          model: 'openai/gpt-5',
          saved: 'openai/gpt-5',
          alerts: [],
        },
      );
    });

    it('gives the keyboard focus to the title once the user dismisses an error', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProject(devaim, TITLE);
      const workspace = findWorkspace(devaim, TITLE);
      await answerMainProcessCalls(devaim.app, 'updateProject', [{ error: SAVE_ERROR }]);
      await workspace.getByRole('switch', { name: 'Auto mode' }).click();

      await workspace.getByRole('button', { name: 'Dismiss' }).press('Enter');

      assert.equal(await waitForFocus(workspace.getByRole('heading', { level: 1, name: TITLE })), true);
      assert.deepEqual(await listAlerts(workspace), []);
    });

    it('asks once to delete the project, even on a double click, and keeps the focus when the user cancels', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProject(devaim, TITLE);
      await holdNextConfirmation(devaim.app);
      const remove = findWorkspace(devaim, TITLE).getByRole('button', { name: 'Delete', exact: true });

      await remove.dblclick();
      await waitUntil(async () => (await listShownConfirmations(devaim.app)).length > 0);
      // A second question would come right after the first one.
      await wait(devaim, 300);
      const questions = (await listShownConfirmations(devaim.app)).length;
      await releaseConfirmation(devaim.app, false);
      await waitUntil(async () => (await remove.getAttribute('aria-disabled')) === null);

      assert.deepEqual(
        { questions, isFocused: await waitForFocus(remove), title: devaim.fetchProjectByTitle(TITLE).issue.title },
        { questions: 1, isFocused: true, title: TITLE },
      );
    });

    it('opens the project before it once the user deletes one, with the focus in the terminal of its agent', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProject(devaim, OTHER_TITLE);
      await createProject(devaim, TITLE);
      await answerNextConfirmation(devaim.app, true);

      await findWorkspace(devaim, TITLE).getByRole('button', { name: 'Delete', exact: true }).click();

      await findWorkspace(devaim, OTHER_TITLE).waitFor();
      assert.equal(await waitForFocus(findTerminalInput(findWorkspace(devaim, OTHER_TITLE), 'Agent')), true);
      assert.equal(await findWorkspace(devaim, TITLE).count(), 0);
    });

    it('stays on the project that the user opened while devaim deletes another one', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      for (const title of [OTHER_TITLE, BUG_TITLE, TITLE]) await createProject(devaim, title);
      await answerNextConfirmation(devaim.app, true);
      const release = await holdMainProcessCalls(devaim.app, 'deleteProject');
      await findWorkspace(devaim, TITLE).getByRole('button', { name: 'Delete', exact: true }).click();

      await findSidebarProject(devaim, OTHER_TITLE).click();
      await release();

      await findSidebarProject(devaim, TITLE).waitFor({ state: 'detached' });
      assert.equal(await findWorkspace(devaim, OTHER_TITLE).isVisible(), true);
    });
  });

  describe('agent', () => {
    it('starts again with its new settings from the banner, which gives the focus to its terminal', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProject(devaim, TITLE);
      const workspace = findWorkspace(devaim, TITLE);
      const starts = await countMainProcessCalls(devaim.app, 'startTerminal');

      await workspace.getByRole('switch', { name: 'Auto mode' }).click();
      await workspace.getByText(RESTART_HINT).waitFor();
      const isSaved = devaim.fetchProjectByTitle(TITLE).isAutoMode;
      await workspace.getByRole('tab', { name: 'Shell' }).click();
      await workspace.getByRole('button', { name: 'Restart agent' }).click();
      await workspace.getByText(RESTART_HINT).waitFor({ state: 'hidden' });
      await waitUntil(async () => (await starts()) === 2);

      assert.deepEqual(
        { isSaved, isFocused: await waitForFocus(findTerminalInput(workspace, 'Agent')), selected: await readSelectedTerminal(workspace) },
        { isSaved: true, isFocused: true, selected: 'Agent' },
      );
    });

    it('no longer offers to restart the agent once it started again from the bar of its terminal', async () => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProject(devaim, TITLE);
      const workspace = findWorkspace(devaim, TITLE);
      await workspace.getByRole('switch', { name: 'Auto mode' }).click();
      await workspace.getByText(RESTART_HINT).waitFor();
      await findTerminalInput(workspace, 'Agent').press('Control+C');
      const restart = findTerminal(workspace, 'Agent').getByRole('button', { name: 'Restart', exact: true });

      await restart.press('Enter');

      await restart.waitFor({ state: 'hidden' });
      await findTerminal(workspace, 'Agent').getByText(AGENT_OUTPUT).waitFor();
      assert.deepEqual(
        {
          isOffered: await workspace.getByText(RESTART_HINT).isVisible(),
          isFocused: await waitForFocus(findTerminalInput(workspace, 'Agent')),
        },
        { isOffered: false, isFocused: true },
      );
    });

    it('starts by itself once the user picks a model that it can use, with the focus left on the list', async () => {
      const devaim = await launchDevaim({ settings: { defaultModel: 'nobody/unknown' } });
      after(() => devaim.close());
      await startProject(devaim, TITLE);
      const workspace = findWorkspace(devaim, TITLE);
      await findTerminal(workspace, 'Agent').getByRole('button', { name: 'Restart', exact: true }).waitFor();
      const model = workspace.getByRole('combobox', { name: 'Model' });
      await model.focus();

      await model.selectOption('openai/gpt-5');

      await findTerminal(workspace, 'Agent').getByText(AGENT_OUTPUT).waitFor();
      assert.equal(await waitForFocus(model), true);
    });
  });

  describe('setup', () => {
    it('leaves the focus and the typing in Investigation when it ends, and starts the agent beside', async () => {
      const devaim = await launchDevaim({ settings: { setupCommand: HELD_SETUP } });
      after(() => devaim.close());
      await startBugProject(devaim);
      const workspace = findWorkspace(devaim, BUG_TITLE);
      await workspace.getByRole('tab', { name: 'Investigation' }).click();
      const editor = workspace.getByRole('textbox', { name: 'Investigation' });
      await editor.click();
      await devaim.page.keyboard.type('The limit ');

      endSetup(devaim, 0);
      await findTerminal(workspace, 'Agent').getByText(AGENT_OUTPUT).waitFor();
      await devaim.page.keyboard.type('is never read');

      await editor.getByText('The limit is never read').waitFor();
      assert.equal(await readSelectedTerminal(workspace), 'Agent');
    });

    it('leaves the user in the shell when it ends, and starts the agent behind', async () => {
      const devaim = await launchDevaim({ settings: { setupCommand: HELD_SETUP } });
      after(() => devaim.close());
      await startBugProject(devaim);
      const workspace = findWorkspace(devaim, BUG_TITLE);
      await workspace.getByRole('tab', { name: 'Shell' }).click();
      await findTerminal(workspace, 'Shell').getByText(/\S/).filter({ visible: true }).first().waitFor();
      await devaim.page.keyboard.type('echo "typed ');
      const starts = await countMainProcessCalls(devaim.app, 'startTerminal');

      endSetup(devaim, 0);
      await waitUntil(async () => (await starts()) === 1);
      await waitUntil(() => devaim.fetchProject(101).agentSessionId !== null);
      await devaim.page.keyboard.type('in one go"');
      await devaim.page.keyboard.press('Enter');

      await findTerminal(workspace, 'Shell')
        .getByText(/^typed in one go\s*$/)
        .waitFor();
      const selected = await readSelectedTerminal(workspace);
      await workspace.getByRole('tab', { name: 'Agent' }).click();
      await findTerminal(workspace, 'Agent').getByText(AGENT_OUTPUT).waitFor();
      assert.equal(selected, 'Shell');
    });

    it('gives the focus of its terminal to the one of the agent when it ends', async () => {
      const devaim = await launchDevaim({ settings: { setupCommand: HELD_SETUP } });
      after(() => devaim.close());
      await startBugProject(devaim);
      const workspace = findWorkspace(devaim, BUG_TITLE);
      const wasInSetup = await waitForFocus(findTerminalInput(workspace, 'Setup'));

      endSetup(devaim, 0);

      assert.deepEqual(
        { wasInSetup, isInAgent: await waitForFocus(findTerminalInput(workspace, 'Agent')) },
        { wasInSetup: true, isInAgent: true },
      );
    });

    it('starts the agent of a project that the user left meanwhile once they open it again', async () => {
      const devaim = await launchDevaim({ settings: { setupCommand: HELD_SETUP } });
      after(() => devaim.close());
      await startBugProject(devaim);
      await devaim.page.getByRole('button', { name: 'Settings', exact: true }).click();
      const starts = await countMainProcessCalls(devaim.app, 'startTerminal');
      endSetup(devaim, 0);
      await waitUntil(() => devaim.fetchProject(101).status === 'ready');
      await wait(devaim, 300);
      const startsWhileHidden = await starts();

      await findSidebarProject(devaim, BUG_TITLE).click();

      const workspace = findWorkspace(devaim, BUG_TITLE);
      await findTerminal(workspace, 'Agent').getByText(AGENT_OUTPUT).waitFor();
      assert.deepEqual(
        { startsWhileHidden, isFocused: await waitForFocus(findTerminalInput(workspace, 'Agent')), starts: await starts() },
        { startsWhileHidden: 0, isFocused: true, starts: 1 },
      );
    });

    it('says that it failed until a retry works, which starts the agent', async () => {
      const devaim = await launchDevaim({ settings: { setupCommand: HELD_SETUP } });
      after(() => devaim.close());
      await startBugProject(devaim);
      const workspace = findWorkspace(devaim, BUG_TITLE);
      const banner = workspace.getByRole('alert').getByText(SETUP_FAILED);
      const retry = workspace.getByRole('button', { name: 'Retry setup' });
      await workspace.getByRole('tab', { name: 'Agent' }).click();
      await workspace.getByText('The agent starts when the setup is done.').waitFor();

      endSetup(devaim, 3);
      await banner.waitFor();
      await retry.click();
      await waitUntil(
        async () =>
          (await banner.isVisible()) &&
          (await findTerminal(workspace, 'Setup').getByRole('status').filter({ hasText: 'code 3' }).count()) > 0,
      );
      const isBackAfterSecondFailure = await banner.isVisible();
      holdSetup(devaim);
      await retry.press('Enter');
      const whileRetrying = {
        isInSetup: await waitForFocus(findTerminalInput(workspace, 'Setup')),
        isBannerShown: await banner.isVisible(),
        selected: await readSelectedTerminal(workspace),
      };
      endSetup(devaim, 0);

      await findTerminal(workspace, 'Agent').getByText(AGENT_OUTPUT).waitFor();
      assert.deepEqual(
        { isBackAfterSecondFailure, whileRetrying, isBannerShown: await banner.isVisible(), status: devaim.fetchProject(101).status },
        {
          isBackAfterSecondFailure: true,
          whileRetrying: { isInSetup: true, isBannerShown: false, selected: 'Setup' },
          isBannerShown: false,
          status: 'ready',
        },
      );
    });

    it('can be skipped once it failed: the agent starts, and takes the focus', async () => {
      const devaim = await launchDevaim({ settings: { setupCommand: 'exit 3' } });
      after(() => devaim.close());
      await startBugProject(devaim);
      const workspace = findWorkspace(devaim, BUG_TITLE);

      await workspace.getByRole('button', { name: 'Start the agent anyway' }).press('Enter');

      await findTerminal(workspace, 'Agent').getByText(AGENT_OUTPUT).waitFor();
      assert.deepEqual(
        {
          isFocused: await waitForFocus(findTerminalInput(workspace, 'Agent')),
          isBannerShown: await workspace.getByText(SETUP_FAILED).isVisible(),
          status: devaim.fetchProject(101).status,
        },
        { isFocused: true, isBannerShown: false, status: 'ready' },
      );
    });

    it('keeps its tab until devaim starts again, and still says that it failed then', async () => {
      const devaim = await launchDevaim({ settings: { setupCommand: 'exit 3' } });
      after(() => devaim.close());
      await startBugProject(devaim);
      await findWorkspace(devaim, BUG_TITLE).getByText(SETUP_FAILED).waitFor();

      await devaim.restart();
      const workspace = findWorkspace(devaim, BUG_TITLE);
      await workspace.getByText(SETUP_FAILED).waitFor();
      const failed = { tabs: await listTerminalTabs(workspace), selected: await readSelectedTerminal(workspace) };
      await workspace.getByRole('button', { name: 'Start the agent anyway' }).click();
      await findTerminal(workspace, 'Agent').getByText(AGENT_OUTPUT).waitFor();
      const skipped = { tabs: await listTerminalTabs(workspace), selected: await readSelectedTerminal(workspace) };
      await devaim.restart();
      await findTerminal(findWorkspace(devaim, BUG_TITLE), 'Agent').getByText(AGENT_OUTPUT).waitFor();

      assert.deepEqual(
        { failed, skipped, ready: await listTerminalTabs(findWorkspace(devaim, BUG_TITLE)) },
        {
          failed: { tabs: ['Agent', 'Shell', 'Setup'], selected: 'Setup' },
          skipped: { tabs: ['Agent', 'Shell', 'Setup'], selected: 'Agent' },
          ready: ['Agent', 'Shell'],
        },
      );
    });
  });

  it('starts an exited shell again under its last output when the user comes back to its tab', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createProject(devaim, TITLE);
    const workspace = findWorkspace(devaim, TITLE);
    const shell = findTerminal(workspace, 'Shell');
    await workspace.getByRole('tab', { name: 'Shell' }).click();
    await shell.getByText(/\S/).filter({ visible: true }).first().waitFor();
    await devaim.page.keyboard.type("printf 'first %s\\n' shell; exit 0");
    await devaim.page.keyboard.press('Enter');
    await shell.getByRole('button', { name: 'Restart', exact: true }).waitFor();

    await workspace.getByRole('tab', { name: 'Agent' }).click();
    await workspace.getByRole('tab', { name: 'Shell' }).click();
    await shell.getByRole('button', { name: 'Restart', exact: true }).waitFor({ state: 'hidden' });
    await devaim.page.keyboard.type("printf 'second %s\\n' shell");
    await devaim.page.keyboard.press('Enter');

    await shell.getByText(/^second shell\s*$/).waitFor();
    assert.equal(await shell.getByText(/^first shell\s*$/).count(), 1);
  });

  it('shows the last lines of a terminal once the window got smaller while its tab was hidden', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createProject(devaim, TITLE);
    const workspace = findWorkspace(devaim, TITLE);
    await findTerminalInput(workspace, 'Agent').focus();
    for (let line = 1; line <= 50; line += 1) {
      await devaim.page.keyboard.type(`line ${line}`);
      await devaim.page.keyboard.press('Enter');
    }
    const lastLine = findTerminal(workspace, 'Agent').getByText(/^> line 50\s*$/);
    await lastLine.waitFor();
    await workspace.getByRole('tab', { name: 'Shell' }).click();

    await devaim.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1200, 640));
    await waitUntil(() => devaim.page.evaluate(() => window.innerHeight === 640));
    await workspace.getByRole('tab', { name: 'Agent' }).click();
    await waitForFocus(findTerminalInput(workspace, 'Agent'));
    // The browser tells the terminal its new size at the next frame.
    await wait(devaim, 500);

    assert.equal(await lastLine.count(), 1);
  });

  it('splits the documents and the terminals the same way in every project, and after a reload', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createProject(devaim, OTHER_TITLE);
    await createProject(devaim, TITLE);
    const findDivider = (title: string) => findWorkspace(devaim, title).getByRole('separator', { name: 'Resize the panels' });
    const readSplit = (title: string) => findDivider(title).getAttribute('aria-valuenow');

    for (let press = 0; press < 5; press += 1) await findDivider(TITLE).press('ArrowRight');
    const moved = await readSplit(TITLE);
    await findSidebarProject(devaim, OTHER_TITLE).click();
    const other = await readSplit(OTHER_TITLE);
    await devaim.page.reload();
    await findDivider(OTHER_TITLE).waitFor();

    assert.deepEqual({ moved, other, reloaded: await readSplit(OTHER_TITLE) }, { moved: '60', other: '60', reloaded: '60' });
  });

  itParam(
    'gives the focus to the terminal on screen when the user opens the project from ${value.from}',
    [
      { from: 'Settings', leave: (devaim: DevaimSession) => devaim.page.getByRole('button', { name: 'Settings', exact: true }).click() },
      { from: 'the project itself', leave: () => Promise.resolve() },
    ],
    async ({ leave }) => {
      const devaim = await launchDevaim();
      after(() => devaim.close());
      await createProject(devaim, TITLE);
      await leave(devaim);

      await findSidebarProject(devaim, TITLE).click();

      assert.equal(await waitForFocus(findTerminalInput(findWorkspace(devaim, TITLE), 'Agent')), true);
    },
  );

  it('opens the project at its new place once it moved, and says what became of the old one until the user closes it', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await createBugProject(devaim);
    const project = devaim.fetchProject(101);
    const result: MoveProjectResult = {
      project: { ...project, branch: 'main-101-moved' },
      cleanup: {
        status: 'kept-unsafe',
        worktreePath: project.worktreePath,
        branch: project.branch,
        reason: text('projects.moveProject.keptUncommittedOne'),
      },
    };
    await answerMainProcessCalls(devaim.app, 'suggestBranches', [{ value: { bug: 'main-101-moved' } }]);
    await answerMainProcessCalls(devaim.app, 'moveProject', [{ value: result }]);
    const workspace = findWorkspace(devaim, BUG_TITLE);
    await workspace.getByRole('tab', { name: 'Changes' }).click();
    const starts = await countMainProcessCalls(devaim.app, 'startTerminal');

    await workspace.getByRole('button', { name: 'Move', exact: true }).click();
    const dialog = devaim.page.getByRole('dialog');
    await dialog.getByLabel('Branch', { exact: true }).fill('main-101-moved');
    await dialog.getByRole('button', { name: 'Move project', exact: true }).click();
    const notice = workspace.getByText('The old worktree and branch were kept: 1 uncommitted change.');
    await notice.waitFor();
    const opened = {
      isInAgent: await waitForFocus(findTerminalInput(workspace, 'Agent')),
      selected: await workspace.getByRole('tablist', { name: 'Documents' }).getByRole('tab', { selected: true }).textContent(),
      starts: await starts(),
    };
    await workspace.getByRole('button', { name: 'Close', exact: true }).press('Enter');
    await notice.waitFor({ state: 'hidden' });

    assert.deepEqual(
      { opened, isInTitle: await waitForFocus(workspace.getByRole('heading', { level: 1, name: BUG_TITLE })) },
      { opened: { isInAgent: true, selected: 'Dashboard', starts: 1 }, isInTitle: true },
    );
  });
});

function findWorkspace({ page }: DevaimSession, title: string): Locator {
  return page.getByRole('region', { name: title, exact: true });
}

function findTerminal(workspace: Locator, name: TerminalName): Locator {
  return workspace.getByRole('tabpanel', { name });
}

function findTerminalInput(workspace: Locator, name: TerminalName): Locator {
  return findTerminal(workspace, name).getByRole('textbox', { name: 'Terminal input' });
}

function listTerminalTabs(workspace: Locator): Promise<string[]> {
  return workspace.getByRole('tablist', { name: 'Terminals' }).getByRole('tab').allInnerTexts();
}

function readSelectedTerminal(workspace: Locator): Promise<string | null> {
  return workspace.getByRole('tablist', { name: 'Terminals' }).getByRole('tab', { selected: true }).textContent();
}

function listAlerts(workspace: Locator): Promise<string[]> {
  return workspace.getByRole('alert').filter({ visible: true, hasText: /\S/ }).allTextContents();
}

async function startProject(devaim: DevaimSession, title: string): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromTitle(devaim, { title });
  await findWorkspace(devaim, title).waitFor();
}

// A project whose agent has started.
async function createProject(devaim: DevaimSession, title: string): Promise<void> {
  await startProject(devaim, title);
  await findTerminal(findWorkspace(devaim, title), 'Agent').getByText(AGENT_OUTPUT).waitFor();
}

async function startBugProject(devaim: DevaimSession): Promise<void> {
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, { issueTitle: BUG_TITLE, typeLabel: 'domain.projectTypes.bug.label' });
  await findWorkspace(devaim, BUG_TITLE).waitFor();
}

async function createBugProject(devaim: DevaimSession): Promise<void> {
  await startBugProject(devaim);
  await findTerminal(findWorkspace(devaim, BUG_TITLE), 'Agent').getByText(AGENT_OUTPUT).waitFor();
}

function endSetup({ rootPath }: DevaimSession, exitCode: number): void {
  const filePath = path.join(rootPath, 'home', 'setup-ends');
  // The setup reads the file as soon as it is there.
  fs.writeFileSync(`${filePath}.tmp`, String(exitCode));
  fs.renameSync(`${filePath}.tmp`, filePath);
}

function holdSetup({ rootPath }: DevaimSession): void {
  fs.rmSync(path.join(rootPath, 'home', 'setup-ends'));
}

function wait({ page }: DevaimSession, milliseconds: number): Promise<void> {
  return page.evaluate((delay) => new Promise((resolve) => setTimeout(resolve, delay)), milliseconds);
}
