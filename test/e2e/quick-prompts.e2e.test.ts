import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, it } from 'node:test';
import type { Page } from 'playwright';
import { generateConversation, generateUserMessage } from '#test-support/generators/conversation.ts';
import { generateTitleOnlyIssue } from '#test-support/generators/issue.ts';
import { generateModelInfo, generateModelList } from '#test-support/generators/model-list.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { generateQuickPrompt } from '#test-support/generators/quick-prompt.ts';
import { generateRepository } from '#test-support/generators/settings.ts';
import { itParam } from '#test-support/it-param.ts';
import { createDemoRepository, createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { answerNextConfirmation, launchDevaim } from './support/launch-devaim.ts';
import { answerMainProcessCalls, countMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
import {
  confirmNewProject,
  createProjectFromTitle,
  findSidebarProject,
  openProjectModels,
  sendToAgent,
  startNewProject,
  waitForRest,
} from './support/project-steps.ts';
import { openSettingsSection } from './support/settings-steps.ts';
import { waitForFocus } from './support/wait-until.ts';

it('marks a project-only model unavailable and offers models that Quick prompts can run', async (t) => {
  const projectModel = generateModelInfo({ id: 'custom/project', name: 'Project-only model', providerId: 'custom' });
  const promptModel = generateModelInfo({ id: 'openai/gpt-5', name: 'GPT-5', providerId: 'openai' });
  const app = await launchDevaim({ settings: { defaultModel: projectModel.id } });
  t.after(() => app.close());
  await answerMainProcessCalls(app.app, 'listQuickPromptModels', [{ value: generateModelList({ models: [promptModel] }) }]);
  const { page } = app;
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  const prompt = page.getByRole('main');
  await prompt.getByText('custom/project is not available. Pick another model.').waitFor();
  const composer = prompt.getByRole('textbox', { name: 'Message the agent' });
  const send = prompt.getByRole('button', { name: 'Send', exact: true });

  await composer.fill('Which files are in the project?');
  assert.equal(await send.isDisabled(), true);
  await prompt.getByRole('button', { name: /Agent:.*custom\/project/ }).click();
  const model = prompt.getByRole('combobox', { name: 'Model', exact: true });
  await model.selectOption(promptModel.id);

  await send.click();
  await prompt.getByRole('heading', { name: 'Which files are in the project?' }).waitFor();
});

it('sends the selected effort to OpenCode on the next question in the same session', async (t) => {
  const sessions = path.join(createTemporaryDirectory(), 'sessions.json');
  fs.writeFileSync(sessions, '[]');
  const devaim = await launchDevaim({
    settings: { quickPromptAgent: { model: 'openai/gpt-5', variant: 'low' } },
    environment: { DEVAIM_FAKE_OPENCODE_SESSIONS: sessions },
  });
  t.after(() => devaim.close());
  const { page } = devaim;
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  const prompt = page.getByRole('main');
  const composer = prompt.getByRole('textbox', { name: 'Message the agent' });
  const allow = prompt.getByRole('button', { name: 'Allow once' });
  const picker = prompt.getByRole('button', { name: /Agent:.*GPT-5/ });
  await picker.waitFor();
  await composer.fill('Ask for a read.');
  await composer.press('Enter');
  await allow.waitFor();

  await picker.click();
  await prompt.getByRole('combobox', { name: 'Effort' }).selectOption('high');
  await picker.click();
  const first = readSession();
  await allow.click();
  await waitForRest(prompt);
  await composer.fill('Check another file. Ask for a read.');
  await composer.press('Enter');
  await allow.waitFor();
  const next = readSession();

  assert.ok(first.id);
  assert.deepEqual(first.model, { providerID: 'openai', id: 'gpt-5', variant: 'low' });
  assert.equal(next.id, first.id);
  assert.deepEqual(next.model, { providerID: 'openai', id: 'gpt-5', variant: 'high' });

  // The fake server records the model from the session's /model request, independently of the picker.
  function readSession() {
    const saved = JSON.parse(fs.readFileSync(sessions, 'utf8')) as { id: string; model: unknown }[];
    assert.equal(saved.length, 1);
    return saved[0]!;
  }
});

it(
  'finishes a read when storage is unavailable and saves the answer on retry without resending the question',
  { skip: process.getuid?.() === 0 || process.platform === 'win32' },
  async (t) => {
    const devaim = await launchDevaim();
    t.after(() => devaim.close());
    const { page, rootPath } = devaim;
    const sent = await countMainProcessCalls(devaim.app, 'sendQuickPrompt');
    const prompt = page.getByRole('main');
    const composer = prompt.getByRole('textbox', { name: 'Message the agent' });
    const retry = prompt.getByRole('button', { name: 'Retry saving' });
    const warning = prompt.getByText(/Could not save this quick prompt/);
    const userData = path.join(rootPath, 'user-data');
    await page.getByRole('button', { name: 'New quick prompt' }).click();
    await composer.fill('Ask for a read.');
    await composer.press('Enter');
    const allow = prompt.getByRole('button', { name: 'Allow once' });
    await allow.waitFor();

    fs.chmodSync(userData, 0o555);
    try {
      await allow.click();
      await waitForRest(prompt);
      await warning.waitFor();
      await composer.fill('Follow-up question');
      assert.equal(await prompt.getByRole('button', { name: 'Send', exact: true }).isEnabled(), true);
    } finally {
      fs.chmodSync(userData, 0o755);
    }
    await retry.click();
    await warning.waitFor({ state: 'detached' });

    assert.equal(await sent(), 1);
    assert.equal(await composer.inputValue(), 'Follow-up question');
    assert.equal(await retry.count(), 0);
    const saved = fs.readFileSync(path.join(userData, 'quick-prompts.json'), 'utf8');
    assert.match(saved, /"kind": "agent-step"/);
  },
);

it('keeps an interrupted deletion readable and lets the user finish it without resuming the missing session', async (t) => {
  const question = generateUserMessage();
  const record = {
    ...generateQuickPrompt({ title: question.text }),
    sessionId: 'ses_removed',
    deletionPending: true,
    conversation: generateConversation({ entries: [question] }),
    citations: {},
    offer: null,
  };
  const devaim = await launchDevaim({ userDataFiles: { 'quick-prompts.json': [record] } });
  t.after(() => devaim.close());
  const { page } = devaim;
  const sent = await countMainProcessCalls(devaim.app, 'sendQuickPrompt');
  const prompt = page.getByRole('main');
  await page.getByRole('button', { name: 'Quick prompts (1)' }).click();
  await page.getByRole('button', { name: new RegExp(`^${question.text}`) }).click();

  await prompt.getByText(/Deletion was interrupted/).waitFor();
  await prompt.getByRole('list', { name: 'Conversation with the agent' }).getByText(question.text).waitFor();
  const composer = prompt.getByRole('textbox', { name: 'Message the agent' });
  await composer.fill('Follow-up');
  await composer.press('Enter');

  assert.equal(await prompt.getByRole('button', { name: 'Send', exact: true }).isDisabled(), true);
  assert.equal(await prompt.getByRole('button', { name: 'Turn into a free project' }).isEnabled(), true);
  await answerNextConfirmation(devaim.app, true);
  await prompt.getByRole('button', { name: 'Quick prompt actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Quick prompts (0)' }).waitFor();
  assert.equal(await sent(), 0);
});

it('holds context confirmation during startup but lets the user cancel or attach once the send is accepted', async (t) => {
  const devaim = await launchDevaim();
  t.after(() => devaim.close());
  const { page } = devaim;
  const release = await holdMainProcessCalls(devaim.app, 'sendQuickPrompt');
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  const prompt = page.getByRole('main');
  const composer = prompt.getByRole('textbox', { name: 'Message the agent' });
  await composer.fill('Where is the count?');
  await composer.press('Enter');
  await prompt.getByRole('button', { name: 'Attach a context' }).click();
  const context = page.getByRole('dialog', { name: 'Attach a context' });
  const fetch = context.getByRole('button', { name: 'Fetch and attach' });
  await context.getByRole('combobox', { name: 'Context' }).selectOption({ label: 'Repository: repo · dev' });

  assert.equal(await fetch.isDisabled(), true);
  assert.equal(await context.getByRole('button', { name: 'Use last fetched' }).isDisabled(), true);
  assert.equal(await context.getByRole('button', { name: 'Cancel' }).isEnabled(), true);
  await release();
  await fetch.click();

  await prompt.getByText(/^origin\/dev · [0-9a-f]{7}$/).waitFor();
});

it('returns keyboard focus to the composer after Send, permission and Stop unless the user moved on', async (t) => {
  const devaim = await launchDevaim();
  t.after(() => devaim.close());
  const { page } = devaim;
  const release = await holdMainProcessCalls(devaim.app, 'sendQuickPrompt');
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  const prompt = page.getByRole('main');
  const composer = prompt.getByRole('textbox', { name: 'Message the agent' });
  const stop = prompt.getByRole('button', { name: 'Stop', exact: true });
  const allow = prompt.getByRole('button', { name: 'Allow once' });
  await composer.fill('Ask for a read.');

  await prompt.getByRole('button', { name: 'Send', exact: true }).press('Enter');
  await stop.waitFor();
  assert.equal(await waitForFocus(composer), true);
  await release();

  // The permission card goes away after the answer.
  await allow.press('Enter');
  await waitForRest(prompt);
  assert.equal(await waitForFocus(composer), true);

  // A stopped turn also removes the control that had the focus.
  await composer.fill('Take your time.');
  await composer.press('Enter');
  await prompt.getByText(/word 3 /).waitFor();
  await stop.press('Enter');
  await stop.waitFor({ state: 'detached' });
  assert.equal(await waitForFocus(composer), true);

  // Moving focus before the answer arrives keeps it on the chosen control.
  const releaseAnswer = await holdMainProcessCalls(devaim.app, 'answerQuickPromptPermission');
  await composer.fill('Ask for a read.');
  await composer.press('Enter');
  await allow.press('Enter');
  const attach = prompt.getByRole('button', { name: 'Attach a context' }).first();
  await attach.focus();
  await releaseAnswer();
  await waitForRest(prompt);
  assert.equal(await waitForFocus(attach), true);
});

it('distinguishes same-named repositories in the context picker and the attached source', async (t) => {
  function repository() {
    const { repoPath, worktreeDir } = createDemoRepository(createTemporaryDirectory());
    return generateRepository({ path: repoPath, worktreeDir, baseBranch: 'dev' });
  }
  const first = repository();
  const second = repository();
  const devaim = await launchDevaim({ settings: { repositories: [first, second], defaultRepositoryId: first.id } });
  t.after(() => devaim.close());
  const { page } = devaim;
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  const prompt = page.getByRole('main');
  await prompt.getByRole('button', { name: 'Attach a context' }).click();
  const context = page.getByRole('dialog', { name: 'Attach a context' });
  const picker = context.getByRole('combobox', { name: 'Context' });
  assert.equal(await picker.getByRole('option', { name: `Repository: ${first.path} · dev`, exact: true }).count(), 1);

  await picker.selectOption({ label: `Repository: ${second.path} · dev` });
  await context.getByRole('button', { name: 'Use last fetched' }).click();

  await prompt.getByText(/^origin\/dev · [0-9a-f]{7}$/).waitFor();
  assert.equal(await prompt.getByText(second.path, { exact: true }).count(), 1);
});

it('names the pinned source of a pending read even after changing the next context to None', async (t) => {
  const devaim = await launchDevaim();
  t.after(() => devaim.close());
  const { page, repoPath } = devaim;
  const prompt = page.getByRole('main');
  const context = page.getByRole('dialog', { name: 'Attach a context' });
  const picker = context.getByRole('combobox', { name: 'Context' });
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  await prompt.getByRole('button', { name: 'Attach a context' }).click();
  await picker.selectOption({ label: 'Repository: repo · dev' });
  await context.getByRole('button', { name: 'Fetch and attach' }).click();
  const ref = await prompt.getByText(/^origin\/dev · [0-9a-f]{7}$/).innerText();
  const composer = prompt.getByRole('textbox', { name: 'Message the agent' });
  await composer.fill('Ask for a read.');
  await composer.press('Enter');
  await prompt.getByRole('heading', { name: 'Allow this read?' }).waitFor();

  await prompt.getByRole('button', { name: 'Change context' }).click();
  await picker.selectOption({ label: 'None' });
  await context.getByRole('button', { name: 'Use this context' }).click();
  await prompt.getByRole('button', { name: 'Attach a context' }).waitFor();

  assert.equal(await prompt.getByText(`Context for this read: repo · ${ref} · ${repoPath}`, { exact: true }).count(), 1);
  await prompt.getByRole('button', { name: 'Allow once' }).click();
  await waitForRest(prompt);
});

it('keeps unsent questions out of History and lets the user return to a draft or confirm deletion', async (t) => {
  const devaim = await launchDevaim();
  t.after(() => devaim.close());
  const { page } = devaim;
  const title = 'Draft workspace';
  const question = 'Where is the retry count?';
  const main = page.getByRole('main');
  const composer = main.getByRole('textbox', { name: 'Message the agent', exact: true });
  const draft = page.getByRole('button', { name: `Draft: ${question}` });
  const newPrompt = page.getByRole('button', { name: 'New quick prompt' });
  await startNewProject(devaim);
  await createProjectFromTitle(devaim, { title });
  await waitForRest(page.getByRole('tabpanel', { name: 'Agent' }));
  await newPrompt.click();

  await composer.fill(question);
  await main.getByRole('button', { name: `← Back to ${title}` }).click();
  await page.getByRole('button', { name: 'All in History' }).click();
  await main.getByText('No quick prompt matches.').waitFor();
  // Saving the app language reloads the renderer, but the window session and the draft continue.
  await page.reload();
  await page.getByRole('button', { name: 'Quick prompts (0)' }).click();
  await draft.click();

  assert.equal(await composer.inputValue(), question);
  assert.equal(await waitForFocus(composer), true);
  assert.equal(await page.getByRole('button', { name: 'Quick prompts (0)' }).count(), 1);
  assert.equal(await main.getByRole('button', { name: `← Back to ${title}` }).count(), 1);

  // Deleting another draft needs confirmation and leaves the first one available.
  await newPrompt.click();
  await main.getByRole('button', { name: 'Attach a context' }).waitFor();
  await composer.fill('Discard this question.');
  const remove = async (confirm: boolean) => {
    await answerNextConfirmation(devaim.app, confirm);
    await main.getByRole('button', { name: 'Quick prompt actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
  };
  await remove(false);
  await page.getByRole('button', { name: 'Draft: Discard this question.' }).click();
  assert.equal(await composer.inputValue(), 'Discard this question.');
  await remove(true);
  await page.getByRole('button', { name: 'Draft: Discard this question.' }).waitFor({ state: 'detached' });
  await draft.click();
  await composer.press('Enter');
  await page.getByRole('button', { name: 'Quick prompts (1)' }).waitFor();
  await main.getByRole('heading', { name: question }).waitFor();
  await page.reload();
  await page.getByRole('button', { name: 'Quick prompts (1)' }).click();
  await main.getByRole('heading', { name: question }).waitFor();
  assert.equal(await composer.inputValue(), '');
  assert.equal(await page.getByRole('button', { name: /^Draft:/ }).count(), 0);
});

it('clears only the accepted draft when the window reloads during a send', async (t) => {
  const devaim = await launchDevaim();
  t.after(() => devaim.close());
  const { page, app } = devaim;
  const prompt = page.getByRole('main');
  const composer = prompt.getByRole('textbox', { name: 'Message the agent' });
  const question = 'Where is the retry count?';
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  const release = await holdMainProcessCalls(app, 'sendQuickPrompt');
  await composer.fill(question);
  await composer.press('Enter');
  await prompt.getByRole('button', { name: 'Stop', exact: true }).waitFor();

  await page.reload();
  await release();
  await page.getByRole('button', { name: 'Quick prompts (1)' }).click();
  await page.getByRole('button', { name: /^Where is the retry count\?/ }).click();
  await prompt.getByRole('heading', { name: question }).waitFor();
  await waitForRest(prompt);

  assert.equal(await composer.inputValue(), '');

  // A new edit belongs to the next draft, even if it ends up identical to the submitted text.
  const releaseFollowUp = await holdMainProcessCalls(app, 'sendQuickPrompt');
  const followUp = 'Show me again.';
  await composer.fill(followUp);
  await composer.press('Enter');
  await prompt.getByRole('button', { name: 'Stop', exact: true }).waitFor();
  await composer.fill('Different draft');
  await composer.fill(followUp);
  await page.reload();
  await releaseFollowUp();
  await prompt.getByText(followUp, { exact: true }).waitFor();
  await waitForRest(prompt);

  assert.equal(await composer.inputValue(), followUp);
});

it('keeps the conversation and Send reachable by scrolling at 200% zoom', async (t) => {
  const devaim = await launchDevaim();
  t.after(() => devaim.close());
  const { page } = devaim;
  const title = 'A project with a long title that takes several lines in a narrow window';
  await startNewProject(devaim);
  await createProjectFromTitle(devaim, { title });
  await waitForRest(page.getByRole('tabpanel', { name: 'Agent' }));
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  const main = page.getByRole('main');
  await main.getByRole('textbox', { name: 'Message the agent' }).fill('What does the count mean?');
  await devaim.app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]!;
    window.setContentSize(1440, 900);
    window.webContents.setZoomFactor(2);
  });
  await page.waitForFunction(() => Math.abs(window.innerWidth - 720) <= 4);
  const send = main.getByRole('button', { name: 'Send', exact: true });

  await main.hover();
  await page.mouse.wheel(0, 1200);
  await page.waitForFunction(
    (button) => {
      const rect = button.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    },
    await send.elementHandle(),
    { timeout: 5000 },
  );

  const conversation = main.getByRole('region', { name: 'Conversation with the agent', exact: true });
  assert.ok(await conversation.evaluate((region) => region.clientHeight >= 100));
  assert.equal(await send.isEnabled(), true);
});

it('opens and focuses a draft, resumes it from History after restart, and confirms deletion', async (t) => {
  const devaim = await launchDevaim({ settings: { theme: 'light' } });
  t.after(() => devaim.close());
  let { page } = devaim;
  const question = 'Where is the daily count?';
  const worktreesBefore = runGit(devaim.repoPath, 'worktree', 'list', '--porcelain');
  const prompt = () => page.getByRole('main');
  const composer = () => prompt().getByRole('textbox', { name: 'Message the agent' });
  const newPrompt = () => page.getByRole('button', { name: 'New quick prompt' });
  const toggle = (count: number) => page.getByRole('button', { name: `Quick prompts (${count})`, exact: true });

  await toggle(0).waitFor();
  assert.equal(await toggle(0).getAttribute('aria-expanded'), 'false');
  await prompt().dispatchEvent('keydown', { key: 'K', code: 'KeyV', ctrlKey: true, shiftKey: true });
  await prompt().getByRole('heading', { name: 'New quick prompt', level: 1 }).waitFor();
  assert.equal(await waitForFocus(composer()), true);
  assert.equal(await toggle(0).count(), 1);
  await prompt().getByRole('button', { name: 'Attach a context' }).click();
  const context = page.getByRole('dialog', { name: 'Attach a context' });
  await context.getByRole('combobox', { name: 'Context' }).selectOption({ label: 'Repository: repo · dev' });
  await context.getByRole('button', { name: 'Fetch and attach' }).click();
  await prompt()
    .getByText(/^origin\/dev · [0-9a-f]{7}$/)
    .waitFor();
  await composer().fill(question);
  await composer().press('Enter');
  await prompt().getByRole('heading', { name: question, level: 1 }).waitFor();
  await waitForRest(prompt());

  const citation = 'https://quick-prompt.invalid/87f1a191-70dc-4cc7-8461-7f6d2fb96378#L350';
  await answerMainProcessCalls(devaim.app, 'readQuickPromptFile', [
    {
      value: {
        path: 'src/invite.ts',
        source: 'repo · origin/dev',
        content: `${'// Earlier line\n'.repeat(349)}return rows;\n`,
      },
    },
  ]);
  await composer().fill(`Say: See [src/invite.ts:350](${citation}).`);
  await composer().press('Enter');
  await prompt().getByRole('link', { name: 'src/invite.ts:350' }).click();
  const file = page.getByRole('dialog', { name: 'src/invite.ts, line 350' });
  const citedLine = file.getByText('return rows;', { exact: false });
  await citedLine.waitFor();
  assert.ok(
    await citedLine.evaluate((line) => {
      const viewport = line.closest('pre')?.getBoundingClientRect();
      const content = line.getBoundingClientRect();
      return viewport && content.top >= viewport.top && content.bottom <= viewport.bottom;
    }),
  );
  await file.getByRole('button', { name: 'Close' }).click();

  await toggle(1).click();
  const row = page.getByRole('button', { name: new RegExp(`^${question.slice(0, -1)}`) });
  assert.equal(await row.getAttribute('aria-current'), 'page');
  assert.match(await row.innerText(), /· just now$/);
  await page.getByRole('button', { name: 'All in History' }).click();
  await page.getByRole('heading', { name: 'Quick prompts' }).waitFor();
  const saved = prompt()
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: question, exact: true }) });
  assert.equal(await saved.getByText('just now', { exact: true }).count(), 1);
  await devaim.restart();
  page = devaim.page;
  await page.getByRole('button', { name: question, exact: true }).click();
  await prompt().getByText(question, { exact: true }).last().waitFor();
  assert.equal(await waitForFocus(composer()), true);

  await answerNextConfirmation(devaim.app, true);
  await prompt().getByRole('button', { name: 'Quick prompt actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await toggle(0).waitFor();
  assert.equal(await waitForFocus(newPrompt()), true);
  assert.equal(runGit(devaim.repoPath, 'worktree', 'list', '--porcelain'), worktreesBefore);
});

it('marks a partial answer as interrupted when the app closes while the agent writes', async (t) => {
  const devaim = await launchDevaim();
  t.after(() => devaim.close());
  const { page } = devaim;
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  const composer = page.getByRole('main').getByRole('textbox', { name: 'Message the agent' });
  await composer.fill('Take your time.');
  await composer.press('Enter');
  await page
    .getByRole('main')
    .getByText(/word 3 /)
    .waitFor();

  await devaim.restart();

  const prompt = devaim.page.getByRole('main');
  await prompt.getByText('The answer was interrupted.').waitFor();
  assert.equal(await prompt.getByText('Stopped', { exact: true }).count(), 1);
  const followUp = prompt.getByRole('textbox', { name: 'Message the agent' });
  await followUp.fill('Where is the count?');
  await followUp.press('Enter');
  await waitForRest(prompt);

  assert.equal(await prompt.getByText(/word 3 /).count(), 1);
  assert.equal(await prompt.getByText('The answer was interrupted.').count(), 1);
  assert.equal(await prompt.getByText('Where is the count?', { exact: true }).count(), 1);
});

it('does not deliver a cancelled share when the receiving model becomes available later', async (t) => {
  const title = 'Invite count';
  const project = generateProject({
    type: 'free',
    issue: generateTitleOnlyIssue({ title }),
    model: 'anthropic/claude-opus-5-5',
    worktreePath: createTemporaryDirectory(),
  });
  const devaim = await launchDevaim({ settings: { disabledProviderIds: ['anthropic'] }, userDataFiles: { 'projects.json': [project] } });
  t.after(() => devaim.close());
  const { page } = devaim;
  const workspace = page.getByRole('region', { name: title });
  const agent = workspace.getByRole('tabpanel', { name: 'Agent' });
  await findSidebarProject(devaim, title).click();
  await agent
    .getByRole('alert')
    .getByText(/is turned off/)
    .waitFor();
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  const prompt = page.getByRole('main');
  const composer = prompt.getByRole('textbox', { name: 'Message the agent' });
  const question = 'Where is the count?';
  await composer.fill(question);
  await composer.press('Enter');
  await waitForRest(prompt);

  await prompt.getByRole('button', { name: `Add to ${title}` }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Send as context' }).click();
  await dialog
    .getByRole('alert')
    .getByText(/is turned off/)
    .waitFor();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await answerNextConfirmation(devaim.app, true);
  await prompt.getByRole('button', { name: 'Quick prompt actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Quick prompts (0)' }).waitFor();
  await findSidebarProject(devaim, title).click();
  const picker = await openProjectModels(workspace);
  await picker.selectOption('openai/gpt-5');
  await waitForRest(agent);

  assert.equal(await agent.getByText(`Quick prompts · ${question}`, { exact: false }).count(), 0);
  assert.deepEqual(devaim.fetchProjectByTitle(title).quickPromptHandoffs ?? [], []);
});

it('shows a permission from the receiving agent after a failed start in the Agent tab', async (t) => {
  const title = 'Recovered model';
  const project = generateProject({
    type: 'free',
    issue: generateTitleOnlyIssue({ title }),
    model: 'anthropic/claude-opus-5-5',
    worktreePath: createTemporaryDirectory(),
  });
  const devaim = await launchDevaim({ settings: { disabledProviderIds: ['anthropic'] }, userDataFiles: { 'projects.json': [project] } });
  t.after(() => devaim.close());
  const { page } = devaim;
  const agent = page.getByRole('tabpanel', { name: 'Agent' });
  await findSidebarProject(devaim, title).click();
  const error = agent.getByRole('alert').getByText(/is turned off/);
  await error.waitFor();
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  const prompt = page.getByRole('main');
  const composer = prompt.getByRole('textbox', { name: 'Message the agent' });
  await composer.fill('Ask for a read.');
  await composer.press('Enter');
  await prompt.getByRole('button', { name: 'Allow once' }).click();
  await waitForRest(prompt);
  await openSettingsSection(devaim, 'Model providers');
  await page.getByRole('switch', { name: 'Use Claude API' }).click();
  await page.getByRole('article', { name: 'Claude API' }).getByText('Off', { exact: true }).waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Quick prompts (1)' }).click();
  await page.getByRole('button', { name: /^Ask for a read\. Recovered model/ }).click();
  const openings = await countMainProcessCalls(devaim.app, 'openConversation');

  await shareWithProject(page, title);
  await agent.getByRole('button', { name: 'Allow once' }).click();
  await waitForRest(agent);

  assert.equal(await openings(), 1);
  assert.equal(await error.count(), 0);
  assert.equal(await agent.getByText('Quick prompts · Ask for a read.', { exact: false }).count(), 1);
});

it('replaces a session deleted through History with the one that received the transcript', async (t) => {
  const devaim = await launchDevaim();
  t.after(() => devaim.close());
  const { page } = devaim;
  const title = 'Previous workspace';
  const oldMessage = 'Only in the previous session';
  const question = 'Where is the new limit?';
  await startNewProject(devaim);
  await createProjectFromTitle(devaim, { title });
  const agent = page.getByRole('tabpanel', { name: 'Agent' });
  await waitForRest(agent);
  await sendToAgent(page, oldMessage);
  await agent.getByText(oldMessage, { exact: true }).waitFor();
  await waitForRest(agent);
  const previous = devaim.fetchProjectByTitle(title).agentSessionId;
  await askInProject(page, question);
  await openSettingsSection(devaim, 'History');
  await page.getByRole('searchbox', { name: 'Search the sessions' }).fill(title);
  const projectSession = page.getByText(`Project: ${title}`, { exact: true });
  await projectSession.waitFor();
  await answerNextConfirmation(devaim.app, true);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await projectSession.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Quick prompts (1)' }).click();
  await page.getByRole('button', { name: /^Where is the new limit\? Previous workspace/ }).click();

  await shareWithProject(page, title);
  await agent.getByText(`Quick prompts · ${question}`, { exact: false }).waitFor();
  await waitForRest(agent);

  assert.notEqual(devaim.fetchProjectByTitle(title).agentSessionId, previous);
  assert.equal(await agent.getByText(oldMessage, { exact: true }).count(), 0);
  assert.equal(await agent.getByText(/The agent has stopped/).count(), 0);
});

itParam(
  'delivers context queued during failed setup to the running agent after ${value}',
  ['Go on without it', 'Retry setup'],
  async (action) => {
    const setupCommand = 'if [ -f "$HOME/ran-setup" ]; then rm "$HOME/ran-setup"; exit 3; fi; touch "$HOME/ran-setup"';
    const devaim = await launchDevaim({ settings: { setupCommand } });
    after(() => devaim.close());
    const { page } = devaim;
    const title = 'Setup recovery';
    await startNewProject(devaim);
    await createProjectFromTitle(devaim, { title });
    const agent = page.getByRole('tabpanel', { name: 'Agent' });
    await waitForRest(agent);
    const sessionId = devaim.fetchProjectByTitle(title).agentSessionId;
    await page.getByRole('tab', { name: 'Setup' }).click();
    await page.getByRole('tabpanel', { name: 'Setup' }).getByRole('button', { name: 'Restart' }).click();
    const recover = page.getByRole('button', { name: action });
    await recover.waitFor();
    const question = 'Which files are ready?';
    await askInProject(page, question);
    await shareWithProject(page, title);
    await recover.waitFor();
    assert.ok(devaim.fetchProjectByTitle(title).quickPromptHandoffs?.[0]?.transcript);

    await recover.click();
    await page.getByRole('tab', { name: 'Agent' }).click();
    await agent.getByText(`Quick prompts · ${question}`, { exact: false }).waitFor();
    await waitForRest(agent);

    const delivery = devaim.fetchProjectByTitle(title).quickPromptHandoffs?.[0];
    assert.ok(sessionId);
    assert.equal(delivery?.deliveredSessionId, sessionId);
    assert.equal(delivery?.transcript, null);
  },
);

async function askInProject(page: Page, question: string): Promise<void> {
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  const prompt = page.getByRole('main');
  const composer = prompt.getByRole('textbox', { name: 'Message the agent' });
  await composer.fill(question);
  await composer.press('Enter');
  await waitForRest(prompt);
}

async function shareWithProject(page: Page, title: string): Promise<void> {
  await page
    .getByRole('main')
    .getByRole('button', { name: `Add to ${title}` })
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send as context' }).click();
}

it('retries only the rejected transcript chosen in the Agent tab', async (t) => {
  const first = { id: 'first', deliveryId: 'one', title: 'The total', transcript: 'User: What is the total?', failed: true } as const;
  const second = { id: 'second', deliveryId: 'two', title: 'The count', transcript: 'User: Where is the count?', failed: true } as const;
  const title = 'Review invitations';
  const project = generateProject({
    type: 'free',
    issue: generateTitleOnlyIssue({ title }),
    worktreePath: createTemporaryDirectory(),
    quickPromptHandoffs: [first, second],
  });
  const devaim = await launchDevaim({ userDataFiles: { 'projects.json': [project] } });
  t.after(() => devaim.close());
  const { page } = devaim;
  await findSidebarProject(devaim, title).click();
  const agent = page.getByRole('tabpanel', { name: 'Agent' });
  await agent.getByText(second.title, { exact: true }).click();
  await agent.getByText(second.transcript, { exact: true }).waitFor();

  await agent.getByRole('button', { name: `Retry handoff: ${second.title}` }).click();
  await agent.getByText(`Quick prompts · ${second.title}`, { exact: false }).waitFor();
  await waitForRest(agent);

  assert.equal(await agent.getByText(`Quick prompts · ${first.title}`, { exact: false }).count(), 0);
  assert.equal(await agent.getByRole('button', { name: `Retry handoff: ${first.title}` }).count(), 1);
  const deliveries = devaim.fetchProjectByTitle(title).quickPromptHandoffs;
  assert.deepEqual(deliveries?.[0], first);
  assert.equal(deliveries?.[1]?.deliveryId, second.deliveryId);
  assert.equal(deliveries?.[1]?.transcript, null);
});

it('keeps Add to separate from Free creation and deduplicates shares after a settings change', async (t) => {
  const devaim = await launchDevaim();
  t.after(() => devaim.close());
  const { page } = devaim;
  const title = 'Invite count';
  const question = 'The invite count?';
  await startNewProject(devaim);
  await createProjectFromTitle(devaim, { title });
  const agent = page.getByRole('tabpanel', { name: 'Agent' });
  await waitForRest(agent);
  await sendToAgent(page, 'Ask for a permission.');
  await agent.getByRole('button', { name: 'Allow once' }).waitFor();
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  const prompt = page.getByRole('main');
  const composer = prompt.getByRole('textbox', { name: 'Message the agent' });
  await composer.fill(question);
  await composer.press('Enter');
  await waitForRest(prompt);

  async function share(): Promise<void> {
    await prompt.getByRole('button', { name: `Add to ${title}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Send as context' }).click();
    await agent.getByRole('button', { name: 'Allow once' }).waitFor();
  }
  await share();
  await page.getByRole('button', { name: 'Quick prompts (1)' }).click();
  const saved = page.getByRole('button', { name: /^The invite count\? Invite count/ });
  await saved.click();
  await prompt.getByRole('switch', { name: 'Auto mode' }).click();
  await share();

  const queued = agent.getByRole('button', { name: `Cancel the message: Quick prompts · ${question}` });
  assert.equal(await queued.count(), 1);
  assert.equal(devaim.fetchProjectByTitle(title).quickPromptHandoffs?.length, 1);

  // The suggested Free branch belongs to the project that received the transcript.
  await saved.click();
  await prompt.getByRole('button', { name: 'Turn into a free project' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Continue' }).click();
  const creation = page.getByRole('dialog', { name: 'New project' });
  await creation.getByRole('button', { name: 'Branch: dev-invite-count' }).waitFor();
  await creation.getByRole('button', { name: 'Create project' }).click();

  await creation.getByRole('alert').filter({ hasText: 'already uses the branch dev-invite-count' }).waitFor();
  assert.equal(devaim.fetchProjectByTitle(title).isAutoMode, false);
});

it('previews and delivers the same question to an existing project and a new free project', async (t) => {
  const devaim = await launchDevaim({ settings: { quickPromptAutoMode: true, theme: 'dark' } });
  t.after(() => devaim.close());
  const { page } = devaim;
  const projectTitle = 'Existing workspace';
  const question = 'Where is the existing code?';
  const prompt = page.getByRole('main');
  const composer = prompt.getByRole('textbox', { name: 'Message the agent', exact: true });

  await startNewProject(devaim);
  await createProjectFromTitle(devaim, { title: projectTitle });
  const agent = page.getByRole('tabpanel', { name: 'Agent' });
  await waitForRest(agent);
  await sendToAgent(page, 'Ask for a permission.');
  await agent.getByRole('button', { name: 'Allow once' }).waitFor();
  await page.getByRole('button', { name: 'New quick prompt' }).click();
  await prompt.getByRole('button', { name: `← Back to ${projectTitle}` }).waitFor();
  await prompt.getByRole('button', { name: 'Change context' }).click();
  const context = page.getByRole('dialog', { name: 'Attach a context' });
  await context.getByRole('combobox', { name: 'Context' }).selectOption({ label: 'None' });
  await context.getByRole('button', { name: 'Use this context' }).click();
  await prompt.getByRole('button', { name: 'Attach a context' }).click();
  await context.getByRole('combobox', { name: 'Context' }).selectOption({ label: `Project: ${projectTitle}` });
  await context.getByRole('button', { name: 'Use this context' }).click();
  assert.equal(await waitForFocus(composer), true);
  await composer.fill(question);
  await composer.press('Enter');
  await waitForRest(prompt);

  await prompt.getByRole('button', { name: `Add to ${projectTitle}` }).click();
  const handoff = page.getByRole('dialog', { name: `Add to ${projectTitle}` });
  await handoff.getByText(`User: ${question}`, { exact: false }).waitFor();
  await handoff.getByRole('button', { name: 'Send as context' }).click();
  const cancel = agent.getByRole('button', { name: `Cancel the message: Quick prompts · ${question}` });
  await cancel.click();
  await cancel.waitFor({ state: 'detached' });

  await page.getByRole('button', { name: 'Quick prompts (1)' }).click();
  const savedPrompt = page.getByRole('button', { name: /^Where is the existing code\? Existing workspace/ });
  await savedPrompt.click();
  await prompt.getByRole('button', { name: `Add to ${projectTitle}` }).click();
  await handoff.getByRole('button', { name: 'Send as context' }).click();
  await cancel.waitFor();
  await agent.getByRole('button', { name: 'Allow once' }).click();
  await cancel.waitFor({ state: 'detached' });
  await agent.getByText(`Quick prompts · ${question}`, { exact: false }).waitFor();

  // Sharing the same preview again supplies the new conversation with its own copy.
  await waitForRest(agent);
  await agent.getByRole('button', { name: 'New conversation' }).click();
  await agent.getByRole('heading', { name: 'Shall we start?' }).waitFor();
  await savedPrompt.click();
  await prompt.getByRole('button', { name: `Add to ${projectTitle}` }).click();
  await handoff.getByRole('button', { name: 'Send as context' }).click();
  await agent.getByText(`Quick prompts · ${question}`, { exact: false }).waitFor();

  async function turnIntoFreeProject(branch?: string): Promise<void> {
    await savedPrompt.click();
    await prompt.getByRole('button', { name: 'Turn into a free project' }).click();
    const preview = page.getByRole('dialog', { name: 'Turn into a free project' });
    await preview.getByText(`User: ${question}`, { exact: false }).waitFor();
    await preview.getByRole('button', { name: 'Continue' }).click();
    const creation = page.getByRole('dialog', { name: 'New project' });
    await creation.getByRole('heading', { name: question }).waitFor();
    if (branch) {
      await creation.getByRole('button', { name: /^Branch:/ }).click();
      await creation.getByRole('textbox', { name: 'Branch' }).fill(branch);
      await creation.getByRole('heading', { name: question }).click();
    }
    await confirmNewProject(devaim);
    await agent.getByText(`Quick prompts · ${question}`, { exact: false }).waitFor();
    await waitForRest(agent);
  }

  await turnIntoFreeProject();
  const first = devaim.fetchProjectByTitle(question);
  await turnIntoFreeProject();
  assert.equal(await agent.getByText(`Quick prompts · ${question}`, { exact: false }).count(), 1);
  await agent.getByRole('button', { name: 'New conversation' }).click();
  await agent.getByRole('heading', { name: 'Shall we start?' }).waitFor();
  await turnIntoFreeProject();

  assert.equal(devaim.fetchProjectByTitle(projectTitle).isAutoMode, false);
  const current = devaim.fetchProjectByTitle(question);
  assert.equal(current.isAutoMode, true);
  assert.equal(current.id, first.id);
  assert.notEqual(current.agentSessionId, first.agentSessionId);
  assert.equal(current.quickPromptHandoffs?.[0]?.deliveredSessionId, current.agentSessionId);
  assert.equal(await page.getByRole('button', { name: 'Quick prompts (1)' }).count(), 1);

  // Two Free projects can share the title, but the picker and preview identify the branch.
  await turnIntoFreeProject('dev-other-count');
  await savedPrompt.click();
  await prompt.getByRole('button', { name: 'Change context' }).click();
  const picker = context.getByRole('combobox', { name: 'Context' });
  assert.equal(await picker.getByRole('option', { name: `Project: ${question} · ${first.branch}`, exact: true }).count(), 1);
  const target = `${question} · dev-other-count`;
  await picker.selectOption({ label: `Project: ${target}` });
  await context.getByRole('button', { name: 'Use this context' }).click();
  await prompt.getByRole('button', { name: `Add to ${target}`, exact: true }).click();
  await page.getByRole('dialog', { name: `Add to ${target}`, exact: true }).waitFor();
});
